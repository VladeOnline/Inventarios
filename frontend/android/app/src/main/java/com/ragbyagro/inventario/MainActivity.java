package com.ragbyagro.inventario;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(GeminiVault.class);
        super.onCreate(savedInstanceState);
    }
}
