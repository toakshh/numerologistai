package com.numerologistai.app;

import android.os.Bundle;
import android.os.Environment;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {

    private static final long KEEP_MS = 10 * 60 * 1000;

    /** Draw behind the status bar on every Android version, not only the newest, so the colour reaches the top. */
    @Override
    public void onCreate(Bundle state) {
        EdgeToEdge.enable(this);
        super.onCreate(state);
    }

    /** The camera app leaves each palm photo in this app's private folder. Clear out old ones. */
    @Override
    public void onStart() {
        super.onStart();
        File folder = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        File[] photos = folder == null ? null : folder.listFiles((dir, name) -> name.startsWith("JPEG_"));
        if (photos == null) return;
        for (File photo : photos) {
            if (System.currentTimeMillis() - photo.lastModified() > KEEP_MS) photo.delete();
        }
    }
}
