package com.energymap.tracker;

import android.content.pm.PackageManager;
import android.util.Log;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.records.MealType;
import androidx.health.connect.client.records.NutritionRecord;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.health.connect.client.units.Mass;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.time.Instant;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import kotlin.jvm.JvmClassMappingKt;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads logged food from Health Connect. The health plugin returns only its
 * calories; this adds the name, meal, macros and nutrients.
 *
 * Values another app left out are left out here too, never sent as 0. Times are
 * epoch milliseconds, energy is kcal, sodium is mg, the rest grams. The shape
 * is shared with the iOS plugin and read by src/services/nutritionHealth.ts,
 * which asks for the permission first.
 */
@CapacitorPlugin(name = "HealthNutrition")
public class HealthNutritionPlugin extends Plugin {

    private static final String TAG = "HealthNutrition";
    private static final int PAGE_SIZE = 1000;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        executor.shutdownNow();
    }

    @PluginMethod
    public void readNutrition(PluginCall call) {
        Long startMs = call.getLong("startMs");
        Long endMs = call.getLong("endMs");
        if (startMs == null || endMs == null || endMs <= startMs) {
            call.reject("startMs and endMs must be a time range");
            return;
        }
        executor.execute(() -> {
            try {
                JSObject result = new JSObject();
                result.put("records", readRecords(Instant.ofEpochMilli(startMs), Instant.ofEpochMilli(endMs)));
                call.resolve(result);
            } catch (Exception e) {
                Log.w(TAG, "Could not read nutrition", e);
                call.reject("Could not read nutrition", e);
            }
        });
    }

    private JSONArray readRecords(Instant start, Instant end) throws Exception {
        HealthConnectClient client = HealthConnectClient.getOrCreate(getContext());
        Map<String, String> appNames = new HashMap<>();
        JSONArray records = new JSONArray();
        String pageToken = null;
        do {
            ReadRecordsRequest<NutritionRecord> request = new ReadRecordsRequest<>(
                JvmClassMappingKt.getKotlinClass(NutritionRecord.class),
                TimeRangeFilter.between(start, end),
                Collections.emptySet(),
                true,
                PAGE_SIZE,
                pageToken
            );
            ReadRecordsResponse<NutritionRecord> response = NotificationReliabilityPlugin.awaitSuspend(
                continuation -> client.readRecords(request, continuation)
            );
            for (NutritionRecord record : response.getRecords()) {
                records.put(toJson(record, appNames));
            }
            pageToken = response.getPageToken();
        } while (pageToken != null && !pageToken.isEmpty());
        return records;
    }

    private JSONObject toJson(NutritionRecord record, Map<String, String> appNames) throws JSONException {
        String packageName = record.getMetadata().getDataOrigin().getPackageName();
        JSONObject item = new JSONObject();
        item.put("source", packageName);
        item.put("sourceName", appNames.computeIfAbsent(packageName, this::getAppName));
        item.put("startMs", record.getStartTime().toEpochMilli());
        item.put("name", record.getName());
        item.put("meal", toMeal(record.getMealType()));
        if (record.getEnergy() != null) {
            item.put("calories", record.getEnergy().getKilocalories());
        }
        putGrams(item, "protein", record.getProtein());
        putGrams(item, "carbs", record.getTotalCarbohydrate());
        putGrams(item, "fats", record.getTotalFat());
        putGrams(item, "fiber", record.getDietaryFiber());
        putGrams(item, "saturatedFats", record.getSaturatedFat());
        putGrams(item, "sugars", record.getSugar());
        if (record.getSodium() != null) {
            item.put("sodium", record.getSodium().getMilligrams());
        }
        return item;
    }

    private static void putGrams(JSONObject item, String key, Mass mass) throws JSONException {
        if (mass != null) {
            item.put(key, mass.getGrams());
        }
    }

    /** `null` leaves the meal out: unknown. */
    private static String toMeal(int mealType) {
        switch (mealType) {
            case MealType.MEAL_TYPE_BREAKFAST:
                return "breakfast";
            case MealType.MEAL_TYPE_LUNCH:
                return "lunch";
            case MealType.MEAL_TYPE_DINNER:
                return "dinner";
            case MealType.MEAL_TYPE_SNACK:
                return "snack";
            default:
                return null;
        }
    }

    /** The manifest's `queries` make apps that use Health Connect visible. */
    private String getAppName(String packageName) {
        PackageManager packages = getContext().getPackageManager();
        try {
            return packages.getApplicationLabel(packages.getApplicationInfo(packageName, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            // Uninstalled since: its records stay.
            return packageName;
        }
    }
}
