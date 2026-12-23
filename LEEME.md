# Mi Claude PRO v0.6 (Windows 10/11)

Chat con IA de código abierto que funciona **en tu propio PC**: sin registro, sin anuncios y sin rastreo.
Usa llama.cpp con el modelo Qwen2.5 3B. Tus datos están en `%AppData%\Mi Claude PRO\` y el historial de chats va cifrado (AES-256-GCM).

*English summary at the end of this file.*

## Qué puede hacer
- **Chatear sin Internet**, con una IA que corre en tu ordenador.
- **Español e inglés**: automático según Windows, o elige con los botones Automático / Español / English.
- **Leer documentos**: PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), libros EPUB, OpenDocument (.odt), ZIP, textos, scripts y código (.txt, .md, .csv, .json, .xml, .html, .bat, .ps1, .sh, .py, .java…). Si la extensión es rara pero el contenido es texto, también lo lee.
- **Dictar por voz** sin Internet (whisper.cpp).
- **Buscar en Internet** solo cuando tú lo pides y lo apruebas.
- **Cambiar de modelo de IA** y **actualizarse** con firma digital, siempre con tu permiso.

## Documentos largos
Pulsa 📎 y elige un archivo. Arriba del cuadro de mensaje aparece su nombre.
- **Preguntas:** la app busca en el documento los fragmentos que más se parecen a tu pregunta (por palabras) y solo esos van a la IA, con su página entre corchetes, por ejemplo `[p. 37]`. Si el documento es corto, la IA recibe todo el texto.
- **Abrir completo:** pulsa «Abrir completo» y la IA recibe **todo** el documento en cada pregunta, no solo fragmentos. Cabe hasta unos 30.000 caracteres si el PC tiene 10 GB de RAM o más (unos 12.000 con menos); responde más despacio. Si el documento no cabe, la app avisa: usa preguntas o «Resumir».
- **Resumir:** pulsa «Resumir» o escribe «resume el documento». En documentos largos eliges entre **Rápido** (8 partes repartidas por todo el documento) y **Completo** (todas las partes, mucho más lento). Ves el avance y puedes cancelar.
- **Límites:** documentos hasta 100 MB; ZIP hasta 2 GB (se leen desde el disco, sin cargarlos enteros: de los archivos que contienen lee solo los documentos de hasta 50 MB). No lee PDF escaneados (solo imágenes, sin texto), Word antiguo (.doc, .xls, .ppt) ni imágenes, audio o vídeo.
- **Todo se lee en tu PC.** El contenido del documento solo llega a la IA local.
- Un modelo pequeño puede equivocarse: revisa lo importante en el documento original.

## Programas y otros archivos (.exe, .dll…)
Nunca se abren ni se ejecutan. La app crea una **ficha técnica**: tamaño, huella SHA-256, tipo detectado y, en programas de Windows, arquitectura y si contienen firma digital (sin verificarla), más los datos de versión (empresa, producto), las secciones, las bibliotecas y funciones de Windows que importa, los nombres de la firma digital y una muestra de textos legibles. Con eso la IA puede explicar qué parece ser el programa, pero **no puede leer su código**. Incluye un enlace para buscar la huella en VirusTotal (solo busca la huella; el archivo no se sube).
La ficha **no demuestra que un archivo sea seguro**: compruébalo con Microsoft Defender o buscando la huella SHA-256 en virustotal.com.

## Otras IA (opcional)
Además de la IA de tu PC puedes conectar otras. Pulsa **⚙** (Conexiones de IA), rellena la clave y el modelo, usa **Probar conexión** y **Guardar**. Luego elige la IA en el selector de la barra lateral.

| Conexión | Tipo | Qué necesitas |
|---|---|---|
| **Claude** (Anthropic), **Gemini** (Google), **ChatGPT** (OpenAI), **Grok** (xAI) | Servicio en Internet | Tu propia **clave de API**. Una suscripción de chat (por ejemplo ChatGPT Plus) no es una clave de API, y el uso de la API puede tener coste. |
| **Ollama** | Local, gratis | Tener Ollama abierto en tu PC (o en tu red). |
| **Otra compatible con OpenAI** | Local o Internet | La dirección y el modelo: sirve para LM Studio, DeepSeek, Groq, OpenRouter… |

- **Privacidad:** con un servicio de Internet, tus mensajes y los fragmentos de documentos que adjuntes se envían a sus servidores. La app **te lo avisa y te pide permiso** una vez por sesión y servicio, y cada respuesta indica quién la dio («Respondió …»).
- **Claves:** se guardan **cifradas** en tu PC (con la protección de tu cuenta de Windows) y la pantalla nunca las recibe de vuelta. Si el sistema no puede cifrar, la clave solo vive en memoria hasta cerrar la app. Con «Quitar clave» se borra.
- **Documentos:** con una IA de Internet, «Abrir completo» admite documentos de hasta unos 100.000 caracteres (con la IA local, unos 30.000), y los resúmenes son mucho más rápidos.
- Los nombres de los modelos cambian con el tiempo: usa «Cargar modelos» para ver los que ofrece tu servicio.
- Copilot no tiene API pública, así que no se puede conectar.
- **Coordinador (varias IA a la vez):** en ⚙ → «Coordinador», elige de 2 a 4 IA listas (puede ser la local) y quién coordina. Después, en el selector aparecen **Consenso** y **Debate**.
  - **Consenso:** cada IA responde por su cuenta, a la vez, y la coordinadora escribe la respuesta recomendada, en qué coinciden, en qué se contradicen y qué conviene verificar. Te muestra también la respuesta de cada IA.
  - **Debate:** igual, pero con una segunda ronda en la que cada IA lee a las demás y corrige antes del resumen.
  - Gasta más: Consenso hace una llamada por IA más una de la coordinadora; Debate, dos por IA más una. Si una IA falla, las demás siguen; si solo responde una, te lo dice. «Detener» las para a todas.
  - Con una IA de Internet entre las participantes, la app pide permiso antes. Con documentos, todas reciben los mismos fragmentos.

## Internet: siempre con tu permiso
Nada sale a Internet sin que lo apruebes en pantalla:
- **Actualizar la app:** al abrir pregunta si quieres buscar actualizaciones (se conecta a github.com). Puedes pedir que la IA revise las notas; instalar es siempre decisión tuya.
- **Búsqueda web (🌐):** la IA propone una consulta corta, tú la ves, la corriges si quieres y pulsas «Buscar». Solo se envía esa consulta a DuckDuckGo y, si este no responde, a Wikipedia. No se envía tu conversación ni tus documentos. Los enlaces de las respuestas piden confirmación antes de abrirse en tu navegador.
- **Otras IA (⚙):** solo si tú las configuras, y con aviso antes de usar un servicio de Internet.
- **Modelos de IA:** busca modelos y versiones nuevas; tú pulsas Descargar y Usar. Cada descarga se verifica con SHA-256 y se borra si no coincide.
- La app **no envía telemetría** ni datos de uso.

## Dictado por voz
Pulsa 🎤 para empezar y otra vez para terminar. La primera vez descarga el modelo de voz (unos 180 MB). Solo se permite el micrófono, nunca cámara ni ubicación.

## Aviso del instalador
El instalador no lleva certificado de pago, así que Windows SmartScreen mostrará «Windows protegió su PC». Pulsa «Más información» y luego «Ejecutar de todas formas».

## Para quien compila el instalador
1. En un PC con Node.js: `npm install` y luego `npm run keys`. Esto crea la clave pública `src/update-pubkey.pem` (se sube al repositorio) y `private-key.pem` en tu carpeta de usuario (nunca se sube).
2. En GitHub: Settings → Secrets and variables → Actions → New repository secret. Nombre `UPDATE_PRIVATE_KEY`; pega **todo** el contenido de la clave privada (con las líneas BEGIN y END). Después borra el archivo.
3. En Actions, ejecuta «Compilar Mi Claude PRO» (Run workflow). Al terminar, en Releases tendrás el instalador, `latest.json` y la lista de modelos firmada.
4. Para publicar una versión nueva, sube el número `version` de `package.json` y vuelve a ejecutarlo. Si repites una versión que ya existe, la publicación falla.
5. La clave privada y la pública **deben ser pareja**: si no lo son, el paso de firma se detiene con un aviso.

## Licencias
Código: MIT (ver `LICENSE`). Componentes de terceros y modelos: ver `THIRD_PARTY_NOTICES.md`.
**Importante:** el modelo por defecto, Qwen2.5 3B, no es Apache-2.0 (licencia Qwen Research). Lee sus condiciones antes de un uso comercial.

---

## English summary
**Mi Claude PRO** is an open-source chat app for Windows 10/11 that runs an AI **on your own PC** (llama.cpp + Qwen2.5 3B): no sign-up, no ads, no tracking, no telemetry.

- **Languages:** Spanish and English, automatic from Windows or chosen with the buttons.
- **Documents:** PDF, Word, Excel, PowerPoint, EPUB, ODT, ZIP, text, scripts and code. “Open in full” sends the whole document with every question (up to about 30,000 characters with 10 GB of RAM or more). Questions use only the most relevant passages (with page numbers); long documents can be summarized quickly (sampled parts) or completely (slow). Scanned PDFs (images only) and old Office formats (.doc, .xls, .ppt) cannot be read.
- **Programs (.exe, .dll…):** never opened or run. The app builds a file card (size, SHA-256, detected type, signature present or not). It does not prove a file is safe: check it with Microsoft Defender or virustotal.com.
- **Internet only with your approval:** updates (github.com), AI models (huggingface.co, SHA-256 verified) and web search (DuckDuckGo, then Wikipedia if needed). Only the short query you approve is sent, never your chat or documents.
- **Local voice dictation** with whisper.cpp.
- **Other AIs (optional, ⚙):** Claude, Gemini, ChatGPT, Grok (with your own API key, stored encrypted), plus Ollama (local) and any OpenAI-compatible server (LM Studio, DeepSeek, Groq…). Internet services need your permission first, and every answer says who gave it.
- **Coordinator (several AIs at once):** pick 2 to 4 ready AIs and a coordinator in ⚙. **Consensus** (all answer, the coordinator compares) and **Debate** (a second round where each AI reads the others) then appear in the selector.
- **Building the installer:** see the Spanish section above. The signing private key and `src/update-pubkey.pem` must be a matching pair.
- **License:** MIT. The default model (Qwen2.5 3B) uses the Qwen Research License, which is not Apache-2.0. See `THIRD_PARTY_NOTICES.md`.
