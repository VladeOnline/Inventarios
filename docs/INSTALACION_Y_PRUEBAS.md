# Preparación de aplicaciones

## Windows

`npm run desktop:package` en `frontend` genera un instalador NSIS en `frontend/release`. La instalación usa su propio almacenamiento local, separado del navegador y del MySQL anterior. El instalador es una compilación de prueba sin firma digital; no se ha validado todavía en una instalación limpia ni está listo para entregarse como versión final.

El instalador y el desinstalador utilizan los gráficos de Rancho Grande de `frontend/resources`. La configuración normal de desinstalación conserva los datos de usuario de Windows (`deleteAppDataOnUninstall: false`); esto debe comprobarse en una instalación de prueba antes de entregar. Android elimina su almacenamiento privado al desinstalar la aplicación: conservar siempre una copia ZIP externa.

Para llevar datos desde el sistema anterior, primero hay que iniciar la aplicación web actualizada y el backend actualizado, entrar con la cuenta existente y preparar una copia local completa. Después se descarga el ZIP desde **Pasar datos** y se carga en la aplicación de Windows. El ZIP del backend anterior tiene otro formato. Una copia experimental incompleta con cambios locales no se reemplaza ni se exporta como si fuera completa; requiere migración segura.

## Android

El proyecto Capacitor está en `frontend/android`. Después de construir la interfaz, `npx cap sync android` copia los archivos y configura los plugins de almacenamiento y de compartir. Se compiló un APK de depuración en `frontend/android/app/build/outputs/apk/debug/app-debug.apk` con Android Studio, SDK y Java 21. Es una versión experimental, firmada para depuración: aún no se ha probado en un dispositivo ni constituye una versión de entrega. Java 25, incluido en esta instalación de Android Studio, no es compatible con el Gradle actual; para esta compilación se usó Java 21 en `.cache/android-build/jdk21`. Ver la [guía oficial de Capacitor](https://capacitorjs.com/docs/v8/getting-started/environment-setup).

El selector de archivos de Android se usa para cargar un ZIP. Para exportaciones se abre el menú nativo para guardar o compartir el archivo. Ambos recorridos y la persistencia tras cerrar o actualizar la app necesitan pruebas en un teléfono real.

## Gemini

Las aplicaciones instaladas pueden guardar una clave configurada en cada dispositivo: Windows usa `safeStorage` de Electron y Android cifra la clave con una clave AES del Android Keystore. La clave no se incluye en el ZIP. Una instalación nueva aún necesita aprovisionamiento inicial por quien prepara el dispositivo; no se ha implementado un instalador ya configurado para don Usuario. El modo navegador conserva la clave solo durante la sesión. La consulta se envía cuando el usuario lo autoriza y compartir inventario requiere una opción adicional. No se ha comprobado todavía el almacenamiento ni la conexión real en ambas aplicaciones instaladas. El cifrado local reduce la exposición en reposo, pero la aplicación debe usar la clave para llamar a Google; no la protege por completo frente a alguien con control del dispositivo. Google recomienda usar un servidor para mantener las claves fuera de aplicaciones cliente en producción. Ver [recomendaciones de Google](https://ai.google.dev/gemini-api/docs/api-key).
