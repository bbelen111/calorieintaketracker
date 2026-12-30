import Foundation
import Capacitor
import HealthKit

/// Reads logged food from HealthKit. The health plugin returns only its
/// calories; this adds the name, meal, macros and nutrients.
///
/// HealthKit stores every nutrient as a sample of its own. Apps that log single
/// foods tie them together in a food correlation; the rest are put together by
/// app, time and food name. Values another app left out are left out here too,
/// never sent as 0. Times are epoch milliseconds, energy is kcal, sodium is mg,
/// the rest grams. The shape is shared with the Android plugin and read by
/// src/services/nutritionHealth.ts.
@objc(HealthNutritionPlugin)
public class HealthNutritionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HealthNutritionPlugin"
    public let jsName = "HealthNutrition"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "readNutrition", returnType: CAPPluginReturnPromise)
    ]

    private struct Nutrient {
        let key: String
        let type: HKQuantityType
        let unit: HKUnit
    }

    /// Samples of one food, or of one meal time when the app names no foods.
    private struct GroupKey: Hashable {
        let source: String
        let start: Date
        let name: String?
    }

    private let healthStore = HKHealthStore()

    private let nutrients: [Nutrient] = [
        Nutrient(key: "calories", type: HKQuantityType(.dietaryEnergyConsumed), unit: .kilocalorie()),
        Nutrient(key: "protein", type: HKQuantityType(.dietaryProtein), unit: .gram()),
        Nutrient(key: "carbs", type: HKQuantityType(.dietaryCarbohydrates), unit: .gram()),
        Nutrient(key: "fats", type: HKQuantityType(.dietaryFatTotal), unit: .gram()),
        Nutrient(key: "fiber", type: HKQuantityType(.dietaryFiber), unit: .gram()),
        Nutrient(key: "saturatedFats", type: HKQuantityType(.dietaryFatSaturated), unit: .gram()),
        Nutrient(key: "sugars", type: HKQuantityType(.dietarySugar), unit: .gram()),
        Nutrient(key: "sodium", type: HKQuantityType(.dietarySodium), unit: .gramUnit(with: .milli))
    ]

    @objc func readNutrition(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable(),
              let startMs = call.getDouble("startMs"),
              let endMs = call.getDouble("endMs"),
              endMs > startMs else {
            call.reject("Health data is not available, or startMs and endMs are not a time range")
            return
        }
        let predicate = HKQuery.predicateForSamples(
            withStart: Date(timeIntervalSince1970: startMs / 1000),
            end: Date(timeIntervalSince1970: endMs / 1000),
            options: .strictStartDate
        )
        // Only the single nutrients: asking for the food correlation itself is
        // not allowed and stops the app. iOS shows the sheet only for types it
        // has never asked about.
        let readTypes = Set<HKObjectType>(nutrients.map { $0.type })
        healthStore.requestAuthorization(toShare: [], read: readTypes) { [weak self] _, error in
            guard let self = self, error == nil else {
                call.reject("Could not ask for access to nutrition", nil, error)
                return
            }
            self.readFoods(predicate) { foods, foodError in
                guard let foods = foods else {
                    call.reject("Could not read nutrition", nil, foodError)
                    return
                }
                self.readLooseSamples(predicate, besides: foods) { samples, sampleError in
                    guard let samples = samples else {
                        call.reject("Could not read nutrition", nil, sampleError)
                        return
                    }
                    let records = foods.map { self.record(of: $0) } + self.records(of: samples)
                    call.resolve(["records": records])
                }
            }
        }
    }

    private func readFoods(
        _ predicate: NSPredicate,
        completion: @escaping ([HKCorrelation]?, Error?) -> Void
    ) {
        let query = HKSampleQuery(
            sampleType: HKCorrelationType(.food),
            predicate: predicate,
            limit: HKObjectQueryNoLimit,
            sortDescriptors: nil
        ) { _, samples, error in
            completion(error == nil ? samples as? [HKCorrelation] ?? [] : nil, error)
        }
        healthStore.execute(query)
    }

    /// Every nutrient sample that is not already part of one of `foods`.
    private func readLooseSamples(
        _ predicate: NSPredicate,
        besides foods: [HKCorrelation],
        completion: @escaping ([HKQuantitySample]?, Error?) -> Void
    ) {
        let known = Set(foods.flatMap { $0.objects.map { $0.uuid } })
        // HealthKit answers on its own queues; collect the parts on one.
        let queue = DispatchQueue(label: "com.energymap.tracker.healthNutrition")
        let group = DispatchGroup()
        var found: [HKQuantitySample] = []
        var firstError: Error?
        for nutrient in nutrients {
            group.enter()
            let query = HKSampleQuery(
                sampleType: nutrient.type,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: nil
            ) { _, samples, error in
                queue.async {
                    firstError = firstError ?? error
                    found.append(contentsOf: (samples as? [HKQuantitySample] ?? []).filter { !known.contains($0.uuid) })
                    group.leave()
                }
            }
            healthStore.execute(query)
        }
        group.notify(queue: queue) {
            completion(firstError == nil ? found : nil, firstError)
        }
    }

    private func record(of food: HKCorrelation) -> [String: Any] {
        let samples = food.objects.compactMap { $0 as? HKQuantitySample }
        return record(of: samples, describedBy: food)
    }

    private func records(of samples: [HKQuantitySample]) -> [[String: Any]] {
        let groups = Dictionary(grouping: samples) { sample in
            GroupKey(
                source: sample.sourceRevision.source.bundleIdentifier,
                start: sample.startDate,
                name: foodName(of: sample)
            )
        }
        return groups.values.compactMap { group in
            group.first.map { record(of: group, describedBy: $0) }
        }
    }

    private func record(of samples: [HKQuantitySample], describedBy sample: HKSample) -> [String: Any] {
        var record: [String: Any] = [
            "source": sample.sourceRevision.source.bundleIdentifier,
            "sourceName": sample.sourceRevision.source.name,
            "startMs": (sample.startDate.timeIntervalSince1970 * 1000).rounded()
        ]
        if let name = foodName(of: sample) {
            record["name"] = name
        }
        if let meal = mealName(of: sample) ?? samples.lazy.compactMap({ self.mealName(of: $0) }).first {
            record["meal"] = meal
        }
        for nutrient in nutrients {
            let values = samples
                .filter { $0.quantityType == nutrient.type }
                .map { $0.quantity.doubleValue(for: nutrient.unit) }
            if !values.isEmpty {
                record[nutrient.key] = values.reduce(0, +)
            }
        }
        return record
    }

    private func foodName(of sample: HKSample) -> String? {
        sample.metadata?[HKMetadataKeyFoodType] as? String
    }

    /// HealthKit has no field for the meal, so apps that note it use a key of
    /// their own. Any text under a key that names a meal is passed on; the
    /// app only uses what it recognises.
    private func mealName(of sample: HKSample) -> String? {
        for (key, value) in sample.metadata ?? [:] where key.lowercased().contains("meal") {
            if let text = value as? String {
                return text
            }
        }
        return nil
    }
}
