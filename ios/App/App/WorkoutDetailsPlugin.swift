import Foundation
import Capacitor
import CoreLocation
import HealthKit

/// Reads what the health plugin does not expose about one HealthKit workout:
/// pauses, elevation gain, cycling / swimming distance, speed, power and route.
///
/// Every part is optional. A part that is missing, refused or unreadable is
/// left out of the result, and the call still resolves. HealthKit never reveals
/// a refused read, so refused data simply looks absent. Times are epoch
/// milliseconds; series are arrays of [time, value]. The shape is shared with
/// the Android plugin and read by src/services/workoutDetails.js.
@objc(WorkoutDetailsPlugin)
public class WorkoutDetailsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WorkoutDetailsPlugin"
    public let jsName = "WorkoutDetails"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "readWorkout", returnType: CAPPluginReturnPromise)
    ]

    private let healthStore = HKHealthStore()

    /// The workout's own total covers whichever of these it was recorded with.
    private let distanceTypes: [HKQuantityType] = [
        HKQuantityType(.distanceWalkingRunning),
        HKQuantityType(.distanceCycling),
        HKQuantityType(.distanceSwimming)
    ]

    private var speedTypes: [HKQuantityType] {
        var types = [HKQuantityType(.runningSpeed)]
        if #available(iOS 17.0, *) {
            types.append(HKQuantityType(.cyclingSpeed))
        }
        return types
    }

    private var powerTypes: [HKQuantityType] {
        var types = [HKQuantityType(.runningPower)]
        if #available(iOS 17.0, *) {
            types.append(HKQuantityType(.cyclingPower))
        }
        return types
    }

    /// Exactly what this plugin queries below. Heart rate, steps and floors are
    /// read, and asked for, by the health plugin.
    private var readTypes: Set<HKObjectType> {
        var types: Set<HKObjectType> = [HKObjectType.workoutType(), HKSeriesType.workoutRoute()]
        for type in distanceTypes + speedTypes + powerTypes {
            types.insert(type)
        }
        return types
    }

    @objc func readWorkout(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable(),
              let workoutId = UUID(uuidString: call.getString("workoutId") ?? "") else {
            call.resolve([:])
            return
        }
        // iOS shows the sheet only for types it has never asked about.
        healthStore.requestAuthorization(toShare: [], read: readTypes) { [weak self] _, _ in
            guard let self = self else {
                call.resolve([:])
                return
            }
            self.findWorkout(workoutId) { workout in
                guard let workout = workout else {
                    call.resolve([:])
                    return
                }
                self.readDetails(of: workout) { call.resolve($0) }
            }
        }
    }

    private func findWorkout(_ id: UUID, completion: @escaping (HKWorkout?) -> Void) {
        let query = HKSampleQuery(
            sampleType: HKObjectType.workoutType(),
            predicate: HKQuery.predicateForObject(with: id),
            limit: 1,
            sortDescriptors: nil
        ) { _, samples, _ in
            completion(samples?.first as? HKWorkout)
        }
        healthStore.execute(query)
    }

    private func readDetails(of workout: HKWorkout, completion: @escaping ([String: Any]) -> Void) {
        var details: [String: Any] = ["pauses": pauses(of: workout)]

        // Cumulative ascent. Left out when absent: "unknown", not "flat".
        if let ascended = workout.metadata?[HKMetadataKeyElevationAscended] as? HKQuantity {
            details["elevationGainMeters"] = ascended.doubleValue(for: .meter())
        }
        for type in distanceTypes {
            if let total = workout.statistics(for: type)?.sumQuantity() {
                details["distanceMeters"] = total.doubleValue(for: .meter())
                break
            }
        }

        // HealthKit answers on its own queues; collect the parts on one.
        let queue = DispatchQueue(label: "com.energymap.tracker.workoutDetails")
        let group = DispatchGroup()

        group.enter()
        readSeries(of: workout, types: speedTypes, unit: HKUnit.meter().unitDivided(by: .second())) { series in
            queue.async {
                details["speed"] = series
                group.leave()
            }
        }
        group.enter()
        readSeries(of: workout, types: powerTypes, unit: .watt()) { series in
            queue.async {
                details["power"] = series
                group.leave()
            }
        }
        group.enter()
        readRoute(of: workout) { points in
            queue.async {
                details["route"] = points
                group.leave()
            }
        }
        group.notify(queue: queue) {
            completion(details)
        }
    }

    private func epochMs(_ date: Date) -> Double {
        (date.timeIntervalSince1970 * 1000).rounded()
    }

    /// Button pauses and automatic (motion) pauses can overlap: paused while
    /// either is on. A pause left open runs to the end of the workout.
    private func pauses(of workout: HKWorkout) -> [[String: Double]] {
        var result: [[String: Double]] = []
        var isPaused = false
        var isMotionPaused = false
        var pausedSince: Date?

        let events = (workout.workoutEvents ?? []).sorted { $0.dateInterval.start < $1.dateInterval.start }
        for event in events {
            switch event.type {
            case .pause: isPaused = true
            case .resume: isPaused = false
            case .motionPaused: isMotionPaused = true
            case .motionResumed: isMotionPaused = false
            default: continue
            }
            let date = event.dateInterval.start
            if isPaused || isMotionPaused {
                pausedSince = pausedSince ?? date
            } else if let start = pausedSince {
                result.append(["startMs": epochMs(start), "endMs": epochMs(date)])
                pausedSince = nil
            }
        }
        if let start = pausedSince {
            result.append(["startMs": epochMs(start), "endMs": epochMs(workout.endDate)])
        }
        return result
    }

    /// Every sample of the first type the workout has, oldest first.
    private func readSeries(
        of workout: HKWorkout,
        types: [HKQuantityType],
        unit: HKUnit,
        completion: @escaping ([[Double]]) -> Void
    ) {
        guard let type = types.first else {
            completion([])
            return
        }
        var series: [[Double]] = []
        var isFinished = false
        let query = HKQuantitySeriesSampleQuery(
            quantityType: type,
            predicate: HKQuery.predicateForObjects(from: workout)
        ) { [weak self] _, quantity, interval, _, done, error in
            guard let self = self, !isFinished else { return }
            if let quantity = quantity, let interval = interval {
                series.append([self.epochMs(interval.start), quantity.doubleValue(for: unit)])
            }
            guard done || error != nil else { return }
            isFinished = true
            if series.isEmpty {
                self.readSeries(of: workout, types: Array(types.dropFirst()), unit: unit, completion: completion)
            } else {
                completion(series.sorted { $0[0] < $1[0] })
            }
        }
        healthStore.execute(query)
    }

    /// `[time, latitude, longitude, altitude or null]`, oldest first.
    private func readRoute(of workout: HKWorkout, completion: @escaping ([[Any]]) -> Void) {
        let query = HKSampleQuery(
            sampleType: HKSeriesType.workoutRoute(),
            predicate: HKQuery.predicateForObjects(from: workout),
            limit: HKObjectQueryNoLimit,
            sortDescriptors: nil
        ) { [weak self] _, samples, _ in
            guard let self = self else {
                completion([])
                return
            }
            self.readLocations(of: samples as? [HKWorkoutRoute] ?? [], found: []) { locations in
                let points: [[Any]] = locations
                    .sorted { $0.timestamp < $1.timestamp }
                    .map { (location: CLLocation) -> [Any] in
                        let altitude: Any = location.verticalAccuracy > 0 ? (location.altitude as Any) : (NSNull() as Any)
                        return [
                            self.epochMs(location.timestamp),
                            location.coordinate.latitude,
                            location.coordinate.longitude,
                            altitude
                        ]
                    }
                completion(points)
            }
        }
        healthStore.execute(query)
    }

    private func readLocations(
        of routes: [HKWorkoutRoute],
        found: [CLLocation],
        completion: @escaping ([CLLocation]) -> Void
    ) {
        guard let route = routes.first else {
            completion(found)
            return
        }
        var all = found
        var isFinished = false
        let query = HKWorkoutRouteQuery(route: route) { [weak self] _, locations, done, error in
            guard !isFinished else { return }
            all.append(contentsOf: locations ?? [])
            guard done || error != nil else { return }
            isFinished = true
            guard let self = self else {
                completion(all)
                return
            }
            self.readLocations(of: Array(routes.dropFirst()), found: all, completion: completion)
        }
        healthStore.execute(query)
    }
}
