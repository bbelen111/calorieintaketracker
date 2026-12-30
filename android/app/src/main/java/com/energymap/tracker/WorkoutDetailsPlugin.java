package com.energymap.tracker;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.PermissionController;
import androidx.health.connect.client.aggregate.AggregationResult;
import androidx.health.connect.client.contracts.ExerciseRouteRequestContract;
import androidx.health.connect.client.permission.HealthPermission;
import androidx.health.connect.client.records.ElevationGainedRecord;
import androidx.health.connect.client.records.ExerciseLap;
import androidx.health.connect.client.records.ExerciseRoute;
import androidx.health.connect.client.records.ExerciseRouteResult;
import androidx.health.connect.client.records.ExerciseSegment;
import androidx.health.connect.client.records.ExerciseSessionRecord;
import androidx.health.connect.client.records.PowerRecord;
import androidx.health.connect.client.records.Record;
import androidx.health.connect.client.records.SpeedRecord;
import androidx.health.connect.client.records.metadata.DataOrigin;
import androidx.health.connect.client.request.AggregateRequest;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.ReadRecordResponse;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.health.connect.client.units.Length;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.time.Instant;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import kotlin.jvm.JvmClassMappingKt;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads what the health plugin does not expose about one Health Connect
 * workout: title, notes, pauses, laps, elevation gain, speed, power and route.
 *
 * Every part is optional. A part that is missing, refused or unreadable is left
 * out of the result, and the call still resolves. Times are epoch milliseconds;
 * series are arrays of [time, value]. The shape is shared with the iOS plugin
 * and read by src/services/workoutDetails.ts.
 */
@CapacitorPlugin(name = "WorkoutDetails")
public class WorkoutDetailsPlugin extends Plugin {

    private static final String TAG = "WorkoutDetails";
    private static final String PREFS_NAME = "EnergyMapWorkoutDetails";
    private static final String KEY_ASKED = "askedForPermissions";
    private static final int PAGE_SIZE = 1000;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    /** Results waiting for the route consent screen, by call id. */
    private final Map<String, JSObject> awaitingRoute = new ConcurrentHashMap<>();

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        executor.shutdownNow();
    }

    @PluginMethod
    public void readWorkout(PluginCall call) {
        executor.execute(() -> {
            Context context = getContext();
            try {
                if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
                    call.resolve(new JSObject());
                    return;
                }
                Set<String> missing = getMissingPermissions(HealthConnectClient.getOrCreate(context));
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                // Asked once: refusing these must not nag on every import.
                if (!missing.isEmpty() && !prefs.getBoolean(KEY_ASKED, false)) {
                    prefs.edit().putBoolean(KEY_ASKED, true).apply();
                    Intent intent = PermissionController.createRequestPermissionResultContract()
                        .createIntent(context, missing);
                    startActivityForResult(call, intent, "permissionsCallback");
                    return;
                }
            } catch (Exception e) {
                Log.w(TAG, "Could not ask for the optional workout permissions", e);
            }
            readDetails(call);
        });
    }

    @ActivityCallback
    private void permissionsCallback(PluginCall call, ActivityResult result) {
        executor.execute(() -> readDetails(call));
    }

    private static <T extends Record> String readPermission(Class<T> type) {
        return HealthPermission.getReadPermission(JvmClassMappingKt.getKotlinClass(type));
    }

    /** The route permission is not listed: Health Connect grants it per workout. */
    private static Set<String> getMissingPermissions(HealthConnectClient client) throws Exception {
        Set<String> missing = new HashSet<>();
        missing.add(readPermission(ElevationGainedRecord.class));
        missing.add(readPermission(SpeedRecord.class));
        missing.add(readPermission(PowerRecord.class));
        Set<String> granted = NotificationReliabilityPlugin.awaitSuspend(continuation ->
            client.getPermissionController().getGrantedPermissions(continuation)
        );
        if (granted != null) {
            missing.removeAll(granted);
        }
        return missing;
    }

    private void readDetails(PluginCall call) {
        JSObject details = new JSObject();
        try {
            HealthConnectClient client = HealthConnectClient.getOrCreate(getContext());
            String workoutId = call.getString("workoutId", "");
            ReadRecordResponse<ExerciseSessionRecord> response = NotificationReliabilityPlugin.awaitSuspend(
                continuation ->
                    client.readRecord(
                        JvmClassMappingKt.getKotlinClass(ExerciseSessionRecord.class),
                        workoutId,
                        continuation
                    )
            );
            ExerciseSessionRecord session = response.getRecord();

            details.put("title", session.getTitle());
            details.put("notes", session.getNotes());
            details.put("pauses", toPauses(session.getSegments()));
            details.put("laps", toLaps(session.getLaps()));
            readElevation(client, session, details);
            readSpeed(client, session, details);
            readPower(client, session, details);

            ExerciseRouteResult route = session.getExerciseRouteResult();
            if (route instanceof ExerciseRouteResult.Data) {
                details.put("route", toRoute(((ExerciseRouteResult.Data) route).getExerciseRoute()));
            } else if (
                route instanceof ExerciseRouteResult.ConsentRequired &&
                // Off for a bulk import: the consent screen opens for each workout.
                Boolean.TRUE.equals(call.getBoolean("askForRoute", true))
            ) {
                requestRoute(call, workoutId, details);
                return;
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not read every workout detail", e);
        }
        call.resolve(details);
    }

    private void requestRoute(PluginCall call, String workoutId, JSObject details) {
        awaitingRoute.put(call.getCallbackId(), details);
        try {
            Intent intent = new ExerciseRouteRequestContract().createIntent(getContext(), workoutId);
            startActivityForResult(call, intent, "routeCallback");
        } catch (Exception e) {
            Log.w(TAG, "Could not ask for the workout route", e);
            awaitingRoute.remove(call.getCallbackId());
            call.resolve(details);
        }
    }

    @ActivityCallback
    private void routeCallback(PluginCall call, ActivityResult result) {
        JSObject details = awaitingRoute.remove(call.getCallbackId());
        if (details == null) {
            details = new JSObject();
        }
        try {
            ExerciseRoute route = new ExerciseRouteRequestContract()
                .parseResult(result.getResultCode(), result.getData());
            if (route != null) {
                details.put("route", toRoute(route));
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not read the workout route", e);
        }
        call.resolve(details);
    }

    private static JSONArray toPauses(List<ExerciseSegment> segments) throws JSONException {
        JSONArray pauses = new JSONArray();
        for (ExerciseSegment segment : segments) {
            if (segment.getSegmentType() == ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE) {
                pauses.put(toInterval(segment.getStartTime(), segment.getEndTime()));
            }
        }
        return pauses;
    }

    private static JSONArray toLaps(List<ExerciseLap> laps) throws JSONException {
        JSONArray result = new JSONArray();
        for (ExerciseLap lap : laps) {
            JSONObject item = toInterval(lap.getStartTime(), lap.getEndTime());
            if (lap.getLength() != null) {
                item.put("distanceMeters", lap.getLength().getMeters());
            }
            result.put(item);
        }
        return result;
    }

    private static JSONObject toInterval(Instant start, Instant end) throws JSONException {
        JSONObject interval = new JSONObject();
        interval.put("startMs", start.toEpochMilli());
        interval.put("endMs", end.toEpochMilli());
        return interval;
    }

    private static JSONArray toRoute(ExerciseRoute route) throws JSONException {
        JSONArray points = new JSONArray();
        for (ExerciseRoute.Location location : route.getRoute()) {
            JSONArray point = new JSONArray();
            point.put(location.getTime().toEpochMilli());
            point.put(location.getLatitude());
            point.put(location.getLongitude());
            point.put(location.getAltitude() == null ? JSONObject.NULL : location.getAltitude().getMeters());
            points.put(point);
        }
        return points;
    }

    private static TimeRangeFilter windowOf(ExerciseSessionRecord session) {
        return TimeRangeFilter.between(session.getStartTime(), session.getEndTime());
    }

    /** Only the app that recorded the workout, so two sources never mix. */
    private static Set<DataOrigin> originOf(ExerciseSessionRecord session) {
        return Collections.singleton(session.getMetadata().getDataOrigin());
    }

    /** Left out when no record exists: that means "unknown", not "flat". */
    private static void readElevation(
        HealthConnectClient client,
        ExerciseSessionRecord session,
        JSObject details
    ) {
        try {
            AggregateRequest request = new AggregateRequest(
                Collections.singleton(ElevationGainedRecord.ELEVATION_GAINED_TOTAL),
                windowOf(session),
                originOf(session)
            );
            AggregationResult result = NotificationReliabilityPlugin.awaitSuspend(continuation ->
                client.aggregate(request, continuation)
            );
            Length gained = result.get(ElevationGainedRecord.ELEVATION_GAINED_TOTAL);
            if (gained != null) {
                details.put("elevationGainMeters", gained.getMeters());
            }
        } catch (Exception e) {
            Log.i(TAG, "Elevation not available: " + e.getMessage());
        }
    }

    private static void readSpeed(HealthConnectClient client, ExerciseSessionRecord session, JSObject details) {
        try {
            JSONArray series = new JSONArray();
            forEachRecord(client, SpeedRecord.class, session, record -> {
                for (SpeedRecord.Sample sample : record.getSamples()) {
                    addSample(series, sample.getTime(), sample.getSpeed().getMetersPerSecond());
                }
            });
            details.put("speed", series);
        } catch (Exception e) {
            Log.i(TAG, "Speed not available: " + e.getMessage());
        }
    }

    private static void readPower(HealthConnectClient client, ExerciseSessionRecord session, JSObject details) {
        try {
            JSONArray series = new JSONArray();
            forEachRecord(client, PowerRecord.class, session, record -> {
                for (PowerRecord.Sample sample : record.getSamples()) {
                    addSample(series, sample.getTime(), sample.getPower().getWatts());
                }
            });
            details.put("power", series);
        } catch (Exception e) {
            Log.i(TAG, "Power not available: " + e.getMessage());
        }
    }

    private static void addSample(JSONArray series, Instant time, double value) throws JSONException {
        JSONArray sample = new JSONArray();
        sample.put(time.toEpochMilli());
        sample.put(value);
        series.put(sample);
    }

    @FunctionalInterface
    private interface RecordVisitor<T> {
        void visit(T record) throws JSONException;
    }

    private static <T extends Record> void forEachRecord(
        HealthConnectClient client,
        Class<T> type,
        ExerciseSessionRecord session,
        RecordVisitor<T> visitor
    ) throws Exception {
        String pageToken = null;
        do {
            ReadRecordsRequest<T> request = new ReadRecordsRequest<>(
                JvmClassMappingKt.getKotlinClass(type),
                windowOf(session),
                originOf(session),
                true,
                PAGE_SIZE,
                pageToken
            );
            ReadRecordsResponse<T> response = NotificationReliabilityPlugin.awaitSuspend(continuation ->
                client.readRecords(request, continuation)
            );
            for (T record : response.getRecords()) {
                visitor.visit(record);
            }
            pageToken = response.getPageToken();
        } while (pageToken != null && !pageToken.isEmpty());
    }
}
