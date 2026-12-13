package com.ragbyagro.inventario;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "GeminiVault")
public class GeminiVault extends Plugin {
    private static final String ALIAS = "rag_gemini_key_v1";
    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey(ALIAS, null);
    }
    @PluginMethod public void write(PluginCall call) {
        String value = call.getString("value", "");
        if (value.length() < 10 || value.length() > 500 || value.matches(".*\\s.*")) { call.reject("Clave inválida"); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
            String encrypted = Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            if (!getContext().getSharedPreferences(ALIAS, 0).edit().putString("secret", iv + ":" + encrypted).commit()) throw new Exception();
            call.resolve();
        } catch (Exception e) { call.reject("No se pudo guardar la configuración protegida."); }
    }
    @PluginMethod public void read(PluginCall call) {
        try {
            String data = getContext().getSharedPreferences(ALIAS, 0).getString("secret", "");
            String value = "";
            if (!data.isEmpty()) {
                String[] parts = data.split(":", 2);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
                value = new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
            }
            JSObject result = new JSObject(); result.put("value", value); call.resolve(result);
        } catch (Exception e) { call.reject("No se pudo leer la configuración protegida."); }
    }
    @PluginMethod public void remove(PluginCall call) {
        if (getContext().getSharedPreferences(ALIAS, 0).edit().remove("secret").commit()) call.resolve();
        else call.reject("No se pudo quitar la configuración.");
    }
}
