package com.energymap.tracker;

import android.os.Bundle;
import android.view.ActionMode;
import android.view.Display;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Before super.onCreate(): it builds the bridge from the plugins
        // registered so far and ignores later ones.
        registerPlugin(NotificationReliabilityPlugin.class);
        registerPlugin(WorkoutDetailsPlugin.class);
        registerPlugin(HealthNutritionPlugin.class);

        super.onCreate(savedInstanceState);

        // Get the WebView and disable scrollbars
        WebView webView = this.getBridge().getWebView();
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        // Disable the "bounce" glow effect
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);

        requestHighestRefreshRate();
    }

    // Many phones run an app at 60Hz unless it asks for more, which makes swipes
    // look coarse on a 120Hz panel. This is a preference: battery saver and the
    // user's display settings still win. Only modes at the current resolution
    // count, so the screen never changes resolution.
    private void requestHighestRefreshRate() {
        Display display = getWindowManager().getDefaultDisplay();
        Display.Mode current = display.getMode();
        Display.Mode best = current;
        for (Display.Mode mode : display.getSupportedModes()) {
            if (mode.getPhysicalWidth() == current.getPhysicalWidth()
                    && mode.getPhysicalHeight() == current.getPhysicalHeight()
                    && mode.getRefreshRate() > best.getRefreshRate()) {
                best = mode;
            }
        }

        WindowManager.LayoutParams params = getWindow().getAttributes();
        params.preferredDisplayModeId = best.getModeId();
        getWindow().setAttributes(params);
    }

    // Suppress the broken native ActionMode popup (the white panel with
    // Capacitor logo that Samsung OneUI shows for text selection).
    @Override
    public void onActionModeStarted(ActionMode mode) {
        mode.finish();
    }

}
 