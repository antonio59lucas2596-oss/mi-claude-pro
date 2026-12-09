# Mi Claude PRO v0.5 (Windows 10/11)

Chat con IA de código abierto (llama.cpp + Qwen2.5 3B), sin registro, sin anuncios, sin rastreo.
Datos en `%AppData%\Mi Claude PRO\` (historial cifrado con AES-256-GCM).

## Pasos para compilar el instalador .exe
1. En tu PC (con Node.js instalado), dentro de esta carpeta: `npm install` y luego `npm run keys`.
2. Abre `private-key.pem`, copia TODO su contenido y en GitHub ve a tu repositorio →
   Settings → Secrets and variables → Actions → New repository secret →
   nombre `UPDATE_PRIVATE_KEY`, pega el contenido. Después borra `private-key.pem`.
3. Sube todo el contenido de esta carpeta a tu repositorio (la clave pública `src/update-pubkey.pem` sí se sube; `private-key.pem` no, está en .gitignore).
4. En GitHub: pestaña Actions → "Compilar Mi Claude PRO" → Run workflow.
5. Al terminar, en Releases tendrás `Mi-Claude-PRO-Setup-0.5.0.exe` y `latest.json`.

## Cómo funcionan las actualizaciones
La app consulta `latest.json` de tu repositorio, te avisa y espera tu permiso. Solo instala si coincide la huella SHA-256 y la firma Ed25519; antes hace copia de tus chats y ajustes en `%AppData%\Mi Claude PRO\backups`.
Para publicar una versión nueva: cambia `version` en package.json y vuelve a lanzar el workflow.

## Aviso
El instalador no lleva certificado de pago, así que Windows SmartScreen mostrará "Windows protegió su PC": pulsa "Más información" → "Ejecutar de todas formas".

## Dictado por voz
Pulsa 🎤 para empezar a grabar y otra vez para terminar: el texto aparece en la caja de mensaje. Funciona sin Internet con whisper.cpp; la primera vez descarga el modelo de voz (~180 MB). Solo se permite el micrófono, nunca cámara ni ubicación.

## Internet: siempre con tu permiso
Nada sale a Internet sin que lo apruebes en pantalla:
- **Actualizar la app**: al abrir pregunta si quieres buscar (botón "Buscar ahora"). Puedes pedir que la IA revise las notas antes de instalar; instalar es siempre decisión tuya.
- **Búsqueda web (🌐)**: al activarla, la IA propone una consulta corta, tú la ves, la corriges si quieres y pulsas "Buscar". Solo se envía esa consulta a DuckDuckGo. Los resultados se muestran en el chat y la respuesta cita las fuentes. Solo usa los fragmentos del buscador, no abre las páginas.
- **Modelos de IA ("Modelos de IA")**: busca modelos nuevos y versiones nuevas; la IA revisa cada uno; tú pulsas Descargar y Usar. Cada descarga se verifica con SHA-256 y se borra si no coincide. Para añadir modelos, edita `src/models.json` (solo archivos .gguf de Hugging Face) y publica una versión: la lista se firma sola.
