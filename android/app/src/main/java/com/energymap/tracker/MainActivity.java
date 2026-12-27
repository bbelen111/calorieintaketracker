package com.energymap.tracker;

import android.os.Bundle;
import android.view.ActionMode;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Before super.onCreate(): it builds the bridge from the plugins
        // registered so far and ignores later ones.
        registerPlugin(NotificationReliabilityPlugin.class);
        registerPlugin(WorkoutDetailsPlugin.class);

        super.onCreate(savedInstanceState);

        // Get the WebView and disable scrollbars
        WebView webView = this.getBridge().getWebView();
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        // Disable the "bounce" glow effect
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
    }

    // Suppress the broken native ActionMode popup (the white panel with
    // Capacitor logo that Samsung OneUI shows for text selection).
    @Override
    public void onActionModeStarted(ActionMode mode) {
        mode.finish();
    }

}
 