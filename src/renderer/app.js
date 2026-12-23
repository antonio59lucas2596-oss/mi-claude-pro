const $ = (id) => document.getElementById(id);
let chats = [], cur = null, busy = false, speakOn = false, settings = { theme: 'dark', fontSize: 16 };
let L = 'es', autoLang = 'es';
let activeDoc = null, docBusy = false;
let provider = 'local', provList = [];
let coord = { members: [], judge: 'local' };
const consented = new Set();            // servicios de la nube que ya aceptaste en esta sesión

// ---------- Idiomas: español e inglés. Automático según Windows, o el que elija la persona ----------
const T = {
  es: {
    stop: 'Detener', copy: 'Copiar', copied: '✓ Copiado', 'doc.page1': '1 pág.',
    'link.confirm': 'Se abrirá este enlace en tu navegador:\n{url}\n\n¿Continuar?',
    newChat: 'Nueva conversación', newBtn: '+ Nueva conversación', theme: 'Tema', models: 'Modelos de IA', upd: 'Buscar actualizaciones',
    send: 'Enviar', ph: 'Escribe tu mensaje…', attach: 'Adjuntar archivo (documento, ZIP, libro, hoja de cálculo, programa…)',
    web: 'Permitir que la IA busque en Internet (te pregunta antes)',
    mic: 'Dictar por voz (pulsa para empezar y otra vez para terminar)', speak: 'Leer respuestas en voz alta',
    language: 'Idioma', auto: 'Automático', es: 'Español', en: 'English',
    deleteChat: '¿Borrar esta conversación?', yes: 'SÍ', allow: 'Permitir', no: 'No', cancel: 'Cancelar', close: 'Cerrar',
    search: 'Buscar', later: 'Más tarde', notNow: 'Ahora no', install: 'Instalar', reviewByAI: 'Que la IA lo revise',
    noReply: '(sin respuesta)', unknown: 'desconocido',
    'ai.downloading': 'Descargando el modelo de IA (una sola vez, unos 2 GB)… {p} %', 'ai.ready': 'Modelo listo.',
    'web.preparing': '🌐 La IA prepara la búsqueda…', 'web.askTitle': 'La IA quiere buscar en Internet',
    'web.askBody': 'Se enviará SOLO esta consulta a DuckDuckGo (html.duckduckgo.com) y, si este no responde, a Wikipedia. No se envía tu conversación. Puedes corregirla:',
    'web.cancelled': '🌐 Búsqueda cancelada. Respondo sin Internet.', 'web.searching': '🌐 Buscando «{q}»…',
    'web.results': '🌐 Resultados de «{q}»:', 'web.noNet': 'Respondo sin Internet.', 'web.sources': 'Fuentes:',
    'upd.new': 'Hay una versión nueva: {v}', 'upd.reviewing': 'La IA está revisando la actualización…',
    'upd.review': 'Revisión de la IA: {r}  (La instalación sigue siendo decisión tuya.)', 'upd.searching': 'Buscando…',
    'upd.latest': 'Ya tienes la última versión.', 'upd.askStart': '¿Buscar actualizaciones de la app? Se conectará a github.com y no se envía ningún dato tuyo.',
    'upd.now': 'Buscar ahora',
    'us.downloading': 'Descargando la actualización…', 'us.verifying': 'Comprobando la firma digital y la huella SHA-256…',
    'us.backup': 'Haciendo copia de seguridad de tus datos…', 'us.installing': 'Abriendo el instalador… la app se cerrará.',
    'm.ask': 'Buscar modelos de IA',
    'm.askBody': 'Se conectará a github.com (lista de modelos firmada) y a huggingface.co (tamaño y huella de cada archivo). No se envía ningún dato tuyo.',
    'm.title': 'Modelos de IA', 'm.checking': 'Consultando…', 'm.list': 'Lista {s} · Memoria RAM de tu PC: {r} GB',
    'm.src.bundled': 'incluida en la app', 'm.src.verified': 'verificada con la firma digital del proyecto',
    'm.inUse': '— EN USO', 'm.license': 'Licencia', 'm.reviewing': 'La IA está revisando…', 'm.noAI': 'No se pudo arrancar la IA.',
    'm.download': 'Descargar', 'm.update': 'Actualizar', 'm.use': 'Usar este modelo',
    'm.confirmDl': 'Se descargarán {size} desde huggingface.co ({repo}) y se verificará su huella SHA-256. ¿Continuar?',
    'm.downloading': 'Descargando… {p} %',
    'st.nuevo': 'No instalado', 'st.al-dia': 'Instalado y al día', 'st.actualizacion': 'Hay una versión nueva',
    'st.instalado': 'Instalado (no se pudo comprobar)', 'st.sin-conexion': 'No disponible ahora',
    'v.downloading': 'Descargando el modelo de voz (una sola vez, unos 180 MB)… {p} %', 'v.ready': 'Modelo de voz listo. Pulsa 🎤 para dictar.',
    'v.nomic': 'No se pudo usar el micrófono. Revisa que esté conectado y que Windows permita su uso a las aplicaciones.',
    'v.fail': 'No se pudo procesar la grabación.',
    'p.system': 'Eres Mi Claude PRO, un asistente útil y claro. Responde siempre en español, salvo que la persona pida otro idioma.',
    'p.query': 'Convierte la pregunta en una consulta corta de búsqueda web (máximo 8 palabras). Responde SOLO con la consulta, sin comillas ni explicaciones.',
    'p.webctx': 'Resultados de una búsqueda web (solo fragmentos, pueden ser incompletos o inexactos). Úsalos si ayudan y cita con [1], [2]… Si no bastan, dilo claramente.',
    'p.updReview': 'Eres un asesor de seguridad y utilidad. En español y en máximo 4 frases, resume qué cambia esta actualización y si hay algo que vigilar antes de instalarla. Si no hay datos suficientes, dilo.',
    'p.updInfo': 'Versión nueva: {v}. Notas: {n}', 'p.noNotes': '(sin notas)',
    'p.modelReview': 'Eres un asesor técnico. En español y en máximo 4 frases, di si este modelo conviene para este PC y por qué. Sé honesto con las dudas; no inventes datos que no se te dan.',
    'p.modelInfo': 'Modelo: {name}. Tamaño: {size}. Estado: {state}. Licencia: {lic}. Notas: {notes}. RAM del PC: {ram} GB.',
    'e.engine-missing': 'Falta el motor llama.cpp en esta instalación.', 'e.model-missing': 'Falta descargar el modelo de IA.',
    'e.engine-crashed': 'El motor de IA se cerró al arrancar.', 'e.engine-timeout': 'El motor de IA tardó demasiado en responder.',
    'e.engine-error': 'Error del motor de IA.', 'e.invalid-request': 'La petición no es válida.',
    'e.download-failed': 'No se pudo descargar. Revisa tu conexión e inténtalo de nuevo.', 'e.download-in-progress': 'Ya hay una descarga en curso.',
    'e.hash-mismatch': 'La huella SHA-256 no coincide: se borró la descarga por seguridad.', 'e.no-space': 'No hay espacio suficiente en el disco.',
    'e.hf-error': 'No se pudo consultar Hugging Face.', 'e.unknown-model': 'Modelo desconocido.',
    'e.no-audio': 'No se oyó nada. Habla más cerca del micrófono.', 'e.audio-too-long': 'La grabación es demasiado larga (máximo unos 12 minutos).',
    'e.invalid-audio': 'El audio no es válido.', 'e.voice-not-ready': 'El dictado por voz aún no está listo.',
    'e.busy': 'Ya se está transcribiendo otra grabación.', 'e.transcription-failed': 'No se pudo transcribir el audio.',
    'e.voice-engine-missing': 'Falta el motor de voz whisper.cpp en esta instalación.',
    'e.empty-query': 'La búsqueda está vacía.', 'e.search-failed': 'No se pudo conectar con el buscador.',
    'e.search-blocked': 'El buscador no respondió (puede estar bloqueando la consulta). Prueba más tarde.', 'e.no-results': 'No hubo resultados.',
    'e.updates-disabled': 'Las actualizaciones están desactivadas en esta instalación.', 'e.repo-not-configured': 'Falta configurar el repositorio de actualizaciones.',
    'e.check-failed': 'No se pudo comprobar si hay actualizaciones.', 'e.invalid-info': 'La información de la actualización no es válida.',
    'e.update-in-progress': 'Ya hay una actualización en curso.', 'e.update-rejected': 'La actualización fue rechazada por seguridad.',
    'e.verification-failed': 'La firma o la huella de la actualización no coinciden: no se instaló.', 'e.backup-failed': 'No se pudo hacer la copia de seguridad: no se instaló.',
    'e.install-failed': 'No se pudo instalar la actualización.', 'e.no-verified-update': 'Primero busca actualizaciones.',
    'doc.chip': '📄 {name} · {size}', 'doc.chipCard': '🧾 {name}', 'doc.loadedCard': 'Archivo cargado: «{name}». No se abre ni se ejecuta: solo veo su ficha técnica (tamaño, huella SHA-256, tipo). Puedes preguntarme por ella.', 'doc.pages': '{n} págs.', 'doc.chars': '{n} caracteres', 'doc.remove': 'Quitar', 'doc.sum': 'Resumir',
    'doc.reading': 'Leyendo el documento…', 'doc.readingPage': 'Leyendo página {i} de {n}…', 'doc.loaded': 'Documento cargado: «{name}». Ya puedes hacerle preguntas o pulsar «Resumir».',
    'doc.noMatch': 'No encontré el tema en el documento; te muestro el principio.',
    'doc.cancelled': 'Resumen cancelado.', 'doc.sumTitle': 'Resumir «{name}»',
    'doc.sumBody': 'Es un documento largo ({parts} partes). La IA trabaja en tu PC y puede tardar: elige cuánto quieres leer.',
    'doc.quick': 'Rápido: {n} partes repartidas (unos {t})', 'doc.full': 'Completo: las {n} partes (unos {t})',
    'doc.sumRunning': 'Resumiendo… parte {i} de {n} (quedan unos {t}). Puedes cancelar.', 'doc.sumReduce': 'Uniendo resúmenes… {i} de {n}', 'doc.sumFinal': 'Escribiendo el resumen final…',
    'doc.sumNote': '(Resumen rápido: se leyeron {u} de {t} partes, repartidas por todo el documento.)', 'doc.sumNoteFull': '(Resumen completo: se leyeron las {t} partes.)',
    'doc.openFull': 'Abrir completo', 'doc.fullOn': '✓ Completo', 'doc.fullTip': 'La IA recibe todo el documento en cada pregunta (responde más despacio)',
    'doc.fullYes': 'Modo completo activado: la IA recibirá todo el documento en cada pregunta. La primera respuesta puede tardar.',
    'doc.fullOff': 'Modo completo desactivado: la IA recibirá solo los fragmentos relevantes.',
    'doc.fullNo': 'No cabe completo: el documento tiene {chars} caracteres y la IA admite unos {max}. Usa preguntas (la IA busca los fragmentos) o «Resumir».',
    'e.doc-too-long': 'El documento no cabe completo en la memoria de la IA. Desactiva «Abrir completo» o usa «Resumir».',
    'doc.sumPrompt': 'Resume el documento.', 'doc.cancel': 'Cancelar', 'dur.s': '{n} s', 'dur.m': '{n} min', 'dur.h': '{h} h {m} min', 'dur.lt': 'menos de un minuto',
    'p.card': 'La persona adjuntó el archivo «{name}», pero no puedes ver su contenido ni su código: solo tienes esta ficha técnica (datos de versión, bibliotecas y funciones que importa, secciones, nombres de la firma) y una muestra de textos legibles que hay dentro. No se ha abierto ni ejecutado. Responde usando solo esa información: explica con claridad qué parece ser el programa, quién lo hace y qué capacidades sugieren sus bibliotecas, aclarando siempre que eso no prueba que sea seguro ni peligroso. No afirmes que el archivo es seguro ni que está libre de virus; si preguntan, explica que se debe comprobar con Microsoft Defender o buscando la huella SHA-256 en virustotal.com.',
    'p.doc': 'La persona adjuntó el documento «{name}». Estos son fragmentos del documento, con su página entre corchetes (pueden estar incompletos). Responde usando solo esta información y cita la página cuando la tengas. Si la respuesta no está en los fragmentos, dilo claramente.',
    'e.doc-unsupported': 'Ese tipo de archivo no se puede leer.', 'e.doc-too-big': 'El archivo es demasiado grande (documentos: máximo 100 MB; ZIP y otros archivos: 2 GB).',
    'e.doc-no-text': 'No encontré texto en el archivo. Si es un PDF escaneado (solo imágenes), esta versión no lo puede leer.',
    'e.doc-protected': 'El archivo está protegido con contraseña.', 'e.doc-read-failed': 'No se pudo leer el archivo. Puede estar dañado.',
    'e.doc-engine-missing': 'Falta el lector de documentos en esta instalación.', 'e.doc-not-found': 'El documento ya no está cargado. Adjúntalo otra vez.', 'e.cancelled': 'Cancelado.',
    'prov.label': 'IA', 'prov.local': 'Local (en este PC)', 'prov.cfg': 'Conexiones de IA', 'prov.customName': 'Otra compatible con OpenAI', 'prov.ollamaName': 'Ollama (local, gratis)',
    'prov.consent': 'Vas a usar {name}, un servicio en Internet. Se enviarán a sus servidores tus mensajes y los fragmentos de documentos que adjuntes. Úsalo solo con información que quieras compartir con ellos. ¿Continuar?',
    'prov.key': 'Clave de API (se guarda cifrada en tu PC)', 'prov.keySaved': 'Clave guardada ✓ (escribe otra para cambiarla)', 'prov.model': 'Modelo (escribe o carga la lista)', 'prov.base': 'Dirección del servidor',
    'prov.load': 'Cargar modelos', 'prov.test': 'Probar conexión', 'prov.save': 'Guardar', 'prov.clear': 'Quitar clave', 'prov.ready': '✓ Lista', 'prov.notReady': 'Sin configurar',
    'prov.saved': 'Guardado.', 'prov.sessionOnly': 'Guardada solo hasta cerrar la app: este sistema no puede cifrarla.', 'prov.testing': 'Probando…', 'prov.testOk': '✓ Funciona ({ms} ms, {n} modelos)', 'prov.testOk0': '✓ Funciona ({ms} ms)',
    'prov.models': '{n} modelos cargados: elige uno.', 'prov.cleared': 'Clave borrada.',
    'prov.via': 'Respondió {name}',
    'prov.warnCloud': 'Servicio en Internet: usa tu propia clave de API y puede tener coste. Tus mensajes y documentos se envían a sus servidores.',
    'prov.warnLocal': 'Funciona en este PC o en tu red: no sale a Internet. Abre Ollama antes de usarlo.',
    'prov.warnCustom': 'Para LM Studio (http://127.0.0.1:1234/v1), DeepSeek (https://api.deepseek.com/v1), Groq, OpenRouter… Si la dirección es de Internet, tus mensajes se envían a ese servicio.',
    'doc.cloud': '☁ se envía a {name}',
    'e.provider-unknown': 'Esa conexión no existe.', 'e.provider-not-ready': 'Falta elegir el modelo de esta conexión.', 'e.provider-no-key': 'Falta la clave de API de esta conexión.',
    'e.provider-bad-url': 'La dirección no es válida: usa https://, o http:// solo en este PC o en tu red.', 'e.provider-bad-model': 'El nombre del modelo no es válido.',
    'e.provider-auth': 'El servicio rechazó la clave. Revisa que esté bien copiada y activa.', 'e.provider-not-found': 'El servicio no encontró el modelo o la dirección. Revisa el nombre del modelo.',
    'e.provider-rate': 'El servicio dice que hay demasiadas peticiones o no queda saldo. Espera un poco o revisa tu cuenta.', 'e.provider-unreachable': 'No se pudo conectar con el servicio. Revisa Internet, o que Ollama esté abierto.',
    'e.provider-timeout': 'El servicio tardó demasiado en responder.', 'e.provider-error': 'El servicio devolvió un error.',
    'coord.title': '👥 Coordinador (varias IA a la vez)',
    'coord.help': 'Elige de 2 a 4 IA. En «Consenso» responden todas a la vez y una coordinadora resume en qué coinciden y en qué no. En «Debate» hay una segunda ronda en la que se leen entre ellas. Gasta varias llamadas: es más lento y, con servicios de Internet, tiene más coste.',
    'coord.members': 'IA que participan (de 2 a 4)', 'coord.judge': 'Coordinadora (escribe la respuesta final)', 'coord.min': 'Elige al menos 2 IA.', 'coord.needMore': 'Configura primero al menos otra IA arriba para poder usar el coordinador.',
    'coord.optConsensus': '👥 Consenso ({n} IA)', 'coord.optDebate': '👥 Debate ({n} IA)', 'coord.consensus': 'Consenso', 'coord.debate': 'Debate',
    'coord.consent': 'Vas a usar varias IA a la vez y entre ellas hay servicios de Internet ({names}). Se enviarán a sus servidores tus mensajes y los fragmentos de documentos que adjuntes. Úsalo solo con información que quieras compartir con ellos. ¿Continuar?',
    'coord.progress': 'Las IA están trabajando… paso {done} de {total}', 'coord.via': 'Coordinador · {mode} · {n} IA', 'coord.stopped': 'Detenido.',
    'e.coord-members': 'El coordinador necesita de 2 a 4 IA distintas y listas para usar.', 'e.coord-no-answers': 'Ninguna IA pudo responder. Revisa las conexiones (⚙).',
    'e.save-failed': 'No se pudo guardar la conversación en el disco. Puedes seguir usando la app, pero no se recordará al cerrarla.', 'e.unexpected': 'Ocurrió un error inesperado. Inténtalo de nuevo.',
    'e.forbidden': 'Acción no permitida.', 'e.unknown': 'Ocurrió un error ({code}).'
  },
  en: {
    stop: 'Stop', copy: 'Copy', copied: '✓ Copied', 'doc.page1': '1 page',
    'link.confirm': 'This link will open in your browser:\n{url}\n\nContinue?',
    newChat: 'New conversation', newBtn: '+ New conversation', theme: 'Theme', models: 'AI models', upd: 'Check for updates',
    send: 'Send', ph: 'Type your message…', attach: 'Attach a file (document, ZIP, book, spreadsheet, program…)',
    web: 'Let the AI search the Internet (it asks you first)',
    mic: 'Dictate by voice (press to start, press again to finish)', speak: 'Read answers aloud',
    language: 'Language', auto: 'Automatic', es: 'Español', en: 'English',
    deleteChat: 'Delete this conversation?', yes: 'YES', allow: 'Allow', no: 'No', cancel: 'Cancel', close: 'Close',
    search: 'Search', later: 'Later', notNow: 'Not now', install: 'Install', reviewByAI: 'Have the AI review it',
    noReply: '(no reply)', unknown: 'unknown',
    'ai.downloading': 'Downloading the AI model (one time only, about 2 GB)… {p} %', 'ai.ready': 'Model ready.',
    'web.preparing': '🌐 The AI is preparing the search…', 'web.askTitle': 'The AI wants to search the Internet',
    'web.askBody': 'ONLY this query will be sent to DuckDuckGo (html.duckduckgo.com) and, if it does not answer, to Wikipedia. Your conversation is not sent. You can edit it:',
    'web.cancelled': '🌐 Search canceled. Answering without the Internet.', 'web.searching': '🌐 Searching “{q}”…',
    'web.results': '🌐 Results for “{q}”:', 'web.noNet': 'Answering without the Internet.', 'web.sources': 'Sources:',
    'upd.new': 'A new version is available: {v}', 'upd.reviewing': 'The AI is reviewing the update…',
    'upd.review': 'AI review: {r}  (Installing is still your decision.)', 'upd.searching': 'Searching…',
    'upd.latest': 'You already have the latest version.', 'upd.askStart': 'Check for app updates? It will connect to github.com and none of your data is sent.',
    'upd.now': 'Check now',
    'us.downloading': 'Downloading the update…', 'us.verifying': 'Checking the digital signature and SHA-256 fingerprint…',
    'us.backup': 'Backing up your data…', 'us.installing': 'Opening the installer… the app will close.',
    'm.ask': 'Search AI models',
    'm.askBody': 'It will connect to github.com (signed model list) and to huggingface.co (size and fingerprint of each file). None of your data is sent.',
    'm.title': 'AI models', 'm.checking': 'Checking…', 'm.list': 'List {s} · Your PC’s RAM: {r} GB',
    'm.src.bundled': 'bundled with the app', 'm.src.verified': 'verified with the project’s digital signature',
    'm.inUse': '— IN USE', 'm.license': 'License', 'm.reviewing': 'The AI is reviewing…', 'm.noAI': 'The AI could not be started.',
    'm.download': 'Download', 'm.update': 'Update', 'm.use': 'Use this model',
    'm.confirmDl': '{size} will be downloaded from huggingface.co ({repo}) and its SHA-256 fingerprint will be verified. Continue?',
    'm.downloading': 'Downloading… {p} %',
    'st.nuevo': 'Not installed', 'st.al-dia': 'Installed and up to date', 'st.actualizacion': 'A new version is available',
    'st.instalado': 'Installed (could not be checked)', 'st.sin-conexion': 'Not available right now',
    'v.downloading': 'Downloading the voice model (one time only, about 180 MB)… {p} %', 'v.ready': 'Voice model ready. Press 🎤 to dictate.',
    'v.nomic': 'The microphone could not be used. Check that it is connected and that Windows allows apps to use it.',
    'v.fail': 'The recording could not be processed.',
    'p.system': 'You are Mi Claude PRO, a helpful and clear assistant. Always answer in English, unless the person asks for another language.',
    'p.query': 'Turn the question into a short web search query (8 words at most). Reply ONLY with the query, with no quotes or explanations.',
    'p.webctx': 'Results of a web search (snippets only, they may be incomplete or inaccurate). Use them if they help and cite them as [1], [2]… If they are not enough, say so clearly.',
    'p.updReview': 'You are a security and usefulness advisor. In English and in 4 sentences at most, summarize what this update changes and whether anything should be watched before installing it. If there is not enough information, say so.',
    'p.updInfo': 'New version: {v}. Notes: {n}', 'p.noNotes': '(no notes)',
    'p.modelReview': 'You are a technical advisor. In English and in 4 sentences at most, say whether this model suits this PC and why. Be honest about doubts; do not invent data you are not given.',
    'p.modelInfo': 'Model: {name}. Size: {size}. Status: {state}. License: {lic}. Notes: {notes}. PC RAM: {ram} GB.',
    'e.engine-missing': 'The llama.cpp engine is missing from this installation.', 'e.model-missing': 'The AI model still needs to be downloaded.',
    'e.engine-crashed': 'The AI engine closed while starting.', 'e.engine-timeout': 'The AI engine took too long to respond.',
    'e.engine-error': 'AI engine error.', 'e.invalid-request': 'The request is not valid.',
    'e.download-failed': 'The download failed. Check your connection and try again.', 'e.download-in-progress': 'A download is already in progress.',
    'e.hash-mismatch': 'The SHA-256 fingerprint does not match: the download was deleted for safety.', 'e.no-space': 'There is not enough disk space.',
    'e.hf-error': 'Hugging Face could not be queried.', 'e.unknown-model': 'Unknown model.',
    'e.no-audio': 'Nothing was heard. Speak closer to the microphone.', 'e.audio-too-long': 'The recording is too long (about 12 minutes at most).',
    'e.invalid-audio': 'The audio is not valid.', 'e.voice-not-ready': 'Voice dictation is not ready yet.',
    'e.busy': 'Another recording is already being transcribed.', 'e.transcription-failed': 'The audio could not be transcribed.',
    'e.voice-engine-missing': 'The whisper.cpp voice engine is missing from this installation.',
    'e.empty-query': 'The search is empty.', 'e.search-failed': 'Could not connect to the search engine.',
    'e.search-blocked': 'The search engine did not answer (it may be blocking the query). Try again later.', 'e.no-results': 'There were no results.',
    'e.updates-disabled': 'Updates are turned off in this installation.', 'e.repo-not-configured': 'The updates repository is not configured.',
    'e.check-failed': 'Could not check for updates.', 'e.invalid-info': 'The update information is not valid.',
    'e.update-in-progress': 'An update is already in progress.', 'e.update-rejected': 'The update was rejected for security reasons.',
    'e.verification-failed': 'The update signature or fingerprint does not match: it was not installed.', 'e.backup-failed': 'The backup could not be made: nothing was installed.',
    'e.install-failed': 'The update could not be installed.', 'e.no-verified-update': 'Check for updates first.',
    'doc.chip': '📄 {name} · {size}', 'doc.chipCard': '🧾 {name}', 'doc.loadedCard': 'File loaded: “{name}”. It is not opened or run: I only see its file card (size, SHA-256 fingerprint, type). You can ask me about it.', 'doc.pages': '{n} pages', 'doc.chars': '{n} characters', 'doc.remove': 'Remove', 'doc.sum': 'Summarize',
    'doc.reading': 'Reading the document…', 'doc.readingPage': 'Reading page {i} of {n}…', 'doc.loaded': 'Document loaded: “{name}”. You can ask it questions or press “Summarize”.',
    'doc.noMatch': 'I did not find that topic in the document; here is the beginning.',
    'doc.cancelled': 'Summary canceled.', 'doc.sumTitle': 'Summarize “{name}”',
    'doc.sumBody': 'This is a long document ({parts} parts). The AI works on your PC and can take a while: choose how much to read.',
    'doc.quick': 'Quick: {n} parts spread across it (about {t})', 'doc.full': 'Complete: all {n} parts (about {t})',
    'doc.sumRunning': 'Summarizing… part {i} of {n} (about {t} left). You can cancel.', 'doc.sumReduce': 'Merging summaries… {i} of {n}', 'doc.sumFinal': 'Writing the final summary…',
    'doc.sumNote': '(Quick summary: {u} of {t} parts were read, spread across the whole document.)', 'doc.sumNoteFull': '(Complete summary: all {t} parts were read.)',
    'doc.openFull': 'Open in full', 'doc.fullOn': '✓ Full', 'doc.fullTip': 'The AI receives the whole document with every question (it answers more slowly)',
    'doc.fullYes': 'Full mode on: the AI will receive the whole document with every question. The first answer may take a while.',
    'doc.fullOff': 'Full mode off: the AI will receive only the relevant passages.',
    'doc.fullNo': 'It does not fit in full: the document has {chars} characters and the AI accepts about {max}. Use questions (the AI looks up the passages) or “Summarize”.',
    'e.doc-too-long': 'The document does not fit whole in the AI’s memory. Turn off “Open in full” or use “Summarize”.',
    'doc.sumPrompt': 'Summarize the document.', 'doc.cancel': 'Cancel', 'dur.s': '{n} s', 'dur.m': '{n} min', 'dur.h': '{h} h {m} min', 'dur.lt': 'less than a minute',
    'p.card': 'The person attached the file “{name}”, but you cannot see its content or code: you only have this file card (version data, imported libraries and functions, sections, signature names) and a sample of readable text found inside it. It was not opened or run. Answer using only that information: explain clearly what the program seems to be, who makes it and what capabilities its libraries suggest, always making clear this does not prove it is safe or dangerous. Do not claim the file is safe or virus-free; if asked, explain that it must be checked with Microsoft Defender or by looking up the SHA-256 fingerprint on virustotal.com.',
    'p.doc': 'The person attached the document “{name}”. These are passages from the document, with their page in brackets (they may be incomplete). Answer using only this information and cite the page when you have it. If the answer is not in the passages, say so clearly.',
    'e.doc-unsupported': 'That file type cannot be read.', 'e.doc-too-big': 'The file is too large (documents: 100 MB at most; ZIP and other files: 2 GB).',
    'e.doc-no-text': 'I found no text in the file. If it is a scanned PDF (images only), this version cannot read it.',
    'e.doc-protected': 'The file is password-protected.', 'e.doc-read-failed': 'The file could not be read. It may be damaged.',
    'e.doc-engine-missing': 'The document reader is missing from this installation.', 'e.doc-not-found': 'The document is no longer loaded. Attach it again.', 'e.cancelled': 'Canceled.',
    'prov.label': 'AI', 'prov.local': 'Local (on this PC)', 'prov.cfg': 'AI connections', 'prov.customName': 'Other OpenAI-compatible', 'prov.ollamaName': 'Ollama (local, free)',
    'prov.consent': 'You are about to use {name}, an Internet service. Your messages and the passages of documents you attach will be sent to its servers. Use it only with information you are happy to share with them. Continue?',
    'prov.key': 'API key (saved encrypted on your PC)', 'prov.keySaved': 'Key saved ✓ (type another to change it)', 'prov.model': 'Model (type it or load the list)', 'prov.base': 'Server address',
    'prov.load': 'Load models', 'prov.test': 'Test connection', 'prov.save': 'Save', 'prov.clear': 'Remove key', 'prov.ready': '✓ Ready', 'prov.notReady': 'Not set up',
    'prov.saved': 'Saved.', 'prov.sessionOnly': 'Saved only until you close the app: this system cannot encrypt it.', 'prov.testing': 'Testing…', 'prov.testOk': '✓ Works ({ms} ms, {n} models)', 'prov.testOk0': '✓ Works ({ms} ms)',
    'prov.models': '{n} models loaded: pick one.', 'prov.cleared': 'Key deleted.',
    'prov.via': 'Answered by {name}',
    'prov.warnCloud': 'Internet service: it uses your own API key and may cost money. Your messages and documents are sent to its servers.',
    'prov.warnLocal': 'Runs on this PC or your network: nothing goes to the Internet. Open Ollama before using it.',
    'prov.warnCustom': 'For LM Studio (http://127.0.0.1:1234/v1), DeepSeek (https://api.deepseek.com/v1), Groq, OpenRouter… If the address is on the Internet, your messages are sent to that service.',
    'doc.cloud': '☁ sent to {name}',
    'e.provider-unknown': 'That connection does not exist.', 'e.provider-not-ready': 'This connection still needs a model.', 'e.provider-no-key': 'This connection still needs its API key.',
    'e.provider-bad-url': 'The address is not valid: use https://, or http:// only on this PC or your network.', 'e.provider-bad-model': 'The model name is not valid.',
    'e.provider-auth': 'The service rejected the key. Check that it is copied correctly and active.', 'e.provider-not-found': 'The service could not find the model or the address. Check the model name.',
    'e.provider-rate': 'The service says there are too many requests or no credit left. Wait a bit or check your account.', 'e.provider-unreachable': 'Could not connect to the service. Check the Internet, or that Ollama is open.',
    'e.provider-timeout': 'The service took too long to answer.', 'e.provider-error': 'The service returned an error.',
    'coord.title': '👥 Coordinator (several AIs at once)',
    'coord.help': 'Pick 2 to 4 AIs. In “Consensus” they all answer at once and a coordinator summarizes where they agree and where they do not. In “Debate” there is a second round where they read each other. It uses several calls: it is slower and, with Internet services, costs more.',
    'coord.members': 'AIs taking part (2 to 4)', 'coord.judge': 'Coordinator (writes the final answer)', 'coord.min': 'Pick at least 2 AIs.', 'coord.needMore': 'First set up at least one more AI above to be able to use the coordinator.',
    'coord.optConsensus': '👥 Consensus ({n} AIs)', 'coord.optDebate': '👥 Debate ({n} AIs)', 'coord.consensus': 'Consensus', 'coord.debate': 'Debate',
    'coord.consent': 'You are about to use several AIs at once, and some are Internet services ({names}). Your messages and the passages of documents you attach will be sent to their servers. Use it only with information you are happy to share with them. Continue?',
    'coord.progress': 'The AIs are working… step {done} of {total}', 'coord.via': 'Coordinator · {mode} · {n} AIs', 'coord.stopped': 'Stopped.',
    'e.coord-members': 'The coordinator needs 2 to 4 different AIs that are ready to use.', 'e.coord-no-answers': 'No AI could answer. Check the connections (⚙).',
    'e.save-failed': 'The conversation could not be saved to disk. You can keep using the app, but it will not be remembered after closing it.', 'e.unexpected': 'An unexpected error occurred. Please try again.',
    'e.forbidden': 'Action not allowed.', 'e.unknown': 'An error occurred ({code}).'
  }
};

const t = (k, v) => {
  let s = (T[L] && T[L][k]) ?? T.es[k] ?? k;
  if (v) for (const x of Object.keys(v)) s = s.split('{' + x + '}').join(String(v[x]));
  return s;
};
const err = (code) => (T[L]['e.' + code] ? t('e.' + code) : t('e.unknown', { code: String(code || '?').slice(0, 60) }));
const noteOf = (n) => (typeof n === 'string' ? n : (n && (n[L] || n.es || n.en)) || '');

async function resolveLang() {
  let loc = '';
  try { loc = String(await api.getLocale() || ''); } catch { loc = ''; }
  autoLang = loc.toLowerCase().startsWith('es') ? 'es' : 'en';
  L = (settings.language === 'es' || settings.language === 'en') ? settings.language : autoLang;
}

function applyLang() {
  document.documentElement.lang = L;
  document.querySelectorAll('[data-i18n]').forEach((e) => { e.textContent = t(e.dataset.i18n); });
  document.querySelectorAll('[data-i18n-title]').forEach((e) => { e.title = t(e.dataset.i18nTitle); });
  document.querySelectorAll('[data-i18n-ph]').forEach((e) => { e.placeholder = t(e.dataset.i18nPh); });
  const chosen = (settings.language === 'es' || settings.language === 'en') ? settings.language : 'auto';
  for (const v of ['auto', 'es', 'en']) $('lang-' + v).classList.toggle('on', v === chosen);
  $('web').textContent = webMode ? '🌐 ' + t('yes') : '🌐';
  if (generating) $('send').textContent = t('stop');
  renderProvSelect();
  renderList();
  renderDocBar();
}

async function setLang(v) {
  const s = { ...settings };
  if (v === 'auto') delete s.language; else s.language = v;
  settings = await api.setSettings(s);
  await resolveLang();
  applyLang();
}

let generating = false;
const provView = (id) => provList.find((p) => p.id === id);
const provName = (id) => (id === 'local' ? t('prov.local') : id === 'custom' ? t('prov.customName') : id === 'ollama' ? t('prov.ollamaName') : (provView(id) ? provView(id).name : id));
const isCloud = (id) => id !== 'local' && !!(provView(id) && provView(id).cloud);
const detailOf = (r) => (r && r.detail ? ' (' + r.detail + ')' : '');

const isCoord = (id) => id === 'coord-consensus' || id === 'coord-debate';
const srcReady = (id) => id === 'local' || !!(provView(id) && provView(id).ready);
const coordMembers = () => coord.members.filter(srcReady);
const coordOk = () => coordMembers().length >= 2;
const coordCfg = () => { const m = coordMembers(); return { mode: provider === 'coord-debate' ? 'debate' : 'consensus', members: m, judge: srcReady(coord.judge) ? coord.judge : m[0] }; };
const effProv = () => (isCoord(provider) ? coordCfg().judge : provider);                       // la IA que hace tareas sueltas (resúmenes, consultas)
const limitProv = () => { if (!isCoord(provider)) return provider; const m = coordCfg().members; return m.includes('local') ? 'local' : m[0]; };   // la de menos memoria manda
const coordCloud = () => [...new Set([...coordMembers(), srcReady(coord.judge) ? coord.judge : ''])].filter((x) => x && isCloud(x));
const cloudIds = () => (isCoord(provider) ? coordCloud() : isCloud(provider) ? [provider] : []);

async function refreshProviders() {
  try { provList = await api.providersList(); } catch { provList = []; }
  if (isCoord(provider) ? !coordOk() : (provider !== 'local' && !(provView(provider) && provView(provider).ready))) provider = 'local';
  renderProvSelect();
}
function renderProvSelect() {
  const sel = $('prov'); sel.textContent = '';
  const add = (v, txt) => { const o = document.createElement('option'); o.value = v; o.textContent = txt; sel.appendChild(o); };
  add('local', t('prov.local'));
  for (const p of provList) if (p.ready) add(p.id, provName(p.id) + (p.model ? ' · ' + p.model : ''));
  if (coordOk()) { add('coord-consensus', t('coord.optConsensus', { n: coordMembers().length })); add('coord-debate', t('coord.optDebate', { n: coordMembers().length })); }
  sel.value = provider;
}
// Avisa de que se envían datos a un servicio de Internet; solo una vez por sesión y servicio
function allowCloud(id) {
  if (!isCloud(id) || consented.has(id)) return true;
  if (!confirm(t('prov.consent', { name: provName(id) }))) return false;
  consented.add(id); return true;
}
// Igual, pero para el coordinador: avisa de todos los servicios de Internet que participan
function allowSel(id) {
  if (!isCoord(id)) return allowCloud(id);
  const pend = coordCloud().filter((x) => !consented.has(x));
  if (!pend.length) return true;
  if (!confirm(t('coord.consent', { names: pend.map(provName).join(', ') }))) return false;
  pend.forEach((x) => consented.add(x)); return true;
}
async function pickProvider(id) {
  if (id !== 'local' && !allowSel(id)) { $('prov').value = provider; return; }
  provider = id; $('prov').value = id;
  try { settings = await api.setSettings({ ...settings, provider: id }); } catch { /* se queda en memoria */ }
  renderDocBar();
}
const URL_RE = /https?:\/\/[^\s<>"'«»“”)\]]+/g;
// Pone el texto en la burbuja y convierte los enlaces en pulsables (siempre piden permiso antes de abrirse)
function setText(div, text) {
  div.textContent = '';
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, '');
    if (m.index > last) div.appendChild(document.createTextNode(text.slice(last, m.index)));
    const a = document.createElement('a');
    a.href = '#'; a.className = 'lnk'; a.textContent = url;
    a.onclick = (e) => { e.preventDefault(); if (confirm(t('link.confirm', { url }))) api.openLink(url); };
    div.appendChild(a);
    last = m.index + url.length;
  }
  if (last < text.length) div.appendChild(document.createTextNode(text.slice(last)));
}
function addCopy(div, via) {
  const bar = document.createElement('div'); bar.className = 'tools';
  if (via) { const v = document.createElement('span'); v.className = 'via'; v.textContent = via; bar.appendChild(v); }
  const b = document.createElement('button'); b.className = 'copy'; b.dataset.i18n = 'copy'; b.textContent = t('copy');
  b.onclick = async () => {
    try { await api.copyText(div.textContent); b.textContent = t('copied'); setTimeout(() => { b.textContent = t('copy'); }, 1500); } catch { /* nada */ }
  };
  bar.appendChild(b); div.after(bar);
}
function deleteChat(c) {
  if (!confirm(t('deleteChat'))) return;
  chats = chats.filter((x) => x !== c); cur = chats[0] || null; saveSafe(); renderList(); renderMsgs();
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const save = () => api.saveChats(chats);
let saveWarned = false;
// Guardar puede fallar (disco lleno, archivo bloqueado…): se avisa una vez y la app sigue funcionando
async function saveSafe() {
  try { await save(); } catch { if (!saveWarned) { saveWarned = true; bubble('assistant', '⚠ ' + t('e.save-failed')); } }
}

function applySettings() {
  document.body.classList.toggle('light', settings.theme === 'light');
  document.body.style.setProperty('--fs', settings.fontSize + 'px');
}

function renderList() {
  const l = $('list'); l.textContent = '';
  for (const c of chats) {
    const d = document.createElement('div');
    d.className = 'item' + (c === cur ? ' on' : '');
    const lbl = document.createElement('span'); lbl.className = 'lbl'; lbl.textContent = c.title || t('newChat');
    const x = document.createElement('button'); x.className = 'del'; x.textContent = '✕'; x.title = t('deleteChat');
    x.onclick = (e) => { e.stopPropagation(); deleteChat(c); };
    d.append(lbl, x);
    d.onclick = () => { cur = c; renderList(); renderMsgs(); };
    d.oncontextmenu = (e) => { e.preventDefault(); deleteChat(c); };
    l.appendChild(d);
  }
}

function bubble(role, text) {
  const d = document.createElement('div');
  d.className = 'm ' + role; d.textContent = text;
  $('msgs').appendChild(d); $('msgs').scrollTop = 1e9;
  return d;
}
function renderMsgs() {
  $('msgs').textContent = '';
  if (!cur) return;
  for (const m of cur.messages) {
    const d = bubble(m.role, m.content);
    if (m.role === 'assistant') { setText(d, m.content); addCopy(d, m.via); }
  }
}

function newChat() { cur = { id: uid(), title: '', messages: [] }; chats.unshift(cur); renderList(); renderMsgs(); }

async function ensureAI() {
  const s = await api.aiStatus();
  if (!s.engine) { bubble('assistant', '⚠ ' + err('engine-missing')); return false; }
  if (!s.model) {
    const b = bubble('assistant', t('ai.downloading', { p: 0 }));
    const off = api.onProgress((p) => { b.textContent = t('ai.downloading', { p: Math.round(p * 100) }); });
    const r = await api.aiDownload();
    if (typeof off === 'function') off();
    if (!r.ok) { b.textContent = '⚠ ' + err(r.error); return false; }
    b.textContent = t('ai.ready');
  }
  return true;
}

// ---------- Documentos largos: PDF, Word y texto (se leen en tu PC; nada sale de él) ----------
let docReading = false, docStatus = '';
const fmtDur = (s) => {
  if (s < 60) return t('dur.lt');
  if (s < 90 * 60) return t('dur.m', { n: Math.max(1, Math.round(s / 60)) });
  return t('dur.h', { h: Math.floor(s / 3600), m: Math.round((s % 3600) / 60) });
};
const fmtSize = (d) => d.kind === 'card' ? '' : (d.pages ? (d.pages === 1 ? t('doc.page1') : t('doc.pages', { n: d.pages })) + ' · ' : '') + t('doc.chars', { n: d.chars.toLocaleString(L === 'es' ? 'es-ES' : 'en-US') });
const isSummary = (s) => /\b(resum\w*|sintetiz\w*|sinopsis|summar\w*|overview|tl;?dr)\b|de qu[eé] (trata|va)\b|what('s| is) (it|this|the (document|book|file)) about/i.test(s) &&
  !/\b(cap[ií]tulo|chapter|p[aá]g(ina)?\.?|page|secci[oó]n|section)\s*\d+/i.test(s);

function renderDocBar() {
  const d = $('docbar'); d.textContent = '';
  if (docReading) { d.hidden = false; d.appendChild(mk('span', 'chip', docStatus || t('doc.reading'))); return; }
  if (!activeDoc) { d.hidden = true; return; }
  d.hidden = false;
  d.appendChild(mk('span', 'chip', t(activeDoc.kind === 'card' ? 'doc.chipCard' : 'doc.chip', { name: activeDoc.name, size: fmtSize(activeDoc) })));
  if (cloudIds().length) d.appendChild(mk('span', 'chip', t('doc.cloud', { name: cloudIds().map(provName).join(', ') })));
  if (docBusy) { d.appendChild(mk('button', 'btn', t('doc.cancel'), () => api.docStop())); return; }
  if (activeDoc.kind !== 'card') {
    const fb = mk('button', activeDoc.full ? 'btn' : 'ghost', t(activeDoc.full ? 'doc.fullOn' : 'doc.openFull'), toggleFull);
    fb.title = t('doc.fullTip');
    d.appendChild(fb);
    d.appendChild(mk('button', 'btn', t('doc.sum'), () => { if (busy) return; $('input').value = t('doc.sumPrompt'); send(); }));
  }
  d.appendChild(mk('button', 'ghost', t('doc.remove'), () => { if (busy) return; api.docRemove(activeDoc.id); activeDoc = null; renderDocBar(); }));
}

async function toggleFull() {
  if (busy || !activeDoc) return;
  const nf = (n) => n.toLocaleString(L === 'es' ? 'es-ES' : 'en-US');
  if (!activeDoc.full) {
    let max = activeDoc.fullMax;
    try { max = (await api.limits(limitProv())).fullMax; } catch { /* se usa el límite al abrir */ }
    if (activeDoc.chars > max) { bubble('assistant', t('doc.fullNo', { chars: nf(activeDoc.chars), max: nf(max) })); return; }
  }
  activeDoc.full = !activeDoc.full;
  bubble('assistant', t(activeDoc.full ? 'doc.fullYes' : 'doc.fullOff'));
  renderDocBar();
}

async function openDoc() {
  if (busy || docReading) return;
  docReading = true; docStatus = t('doc.reading'); renderDocBar();
  const off = api.onDocProgress((p) => { if (p && p.page) { docStatus = t('doc.readingPage', { i: p.page, n: p.pages }); renderDocBar(); } });
  let r;
  try { r = await api.docOpen(L); } catch { r = { ok: false, error: 'doc-read-failed' }; }
  if (typeof off === 'function') off();
  docReading = false;
  if (r.ok) {
    if (activeDoc) api.docRemove(activeDoc.id);
    activeDoc = r.doc;
    bubble('assistant', t(r.doc.kind === 'card' ? 'doc.loadedCard' : 'doc.loaded', { name: r.doc.name }));
  } else if (!r.canceled) bubble('assistant', '⚠ ' + err(r.error) + (r.detail ? ' (' + r.detail + ')' : ''));
  renderDocBar();
}

function choose(title, lines, buttons) {
  return new Promise((res) => {
    $('mt').textContent = title; $('mb').textContent = ''; $('mf').textContent = '';
    for (const l of lines) $('mb').appendChild(mk('p', '', l));
    for (const b of buttons) $('mf').appendChild(mk('button', b.cls, b.label, () => { $('modal').hidden = true; res(b.id); }));
    $('modal').hidden = false;
  });
}

// Devuelve true si hizo el resumen (la pregunta ya está contestada)
async function summarizeDoc() {
  const pl = await api.docPlan(activeDoc.id);
  if (!pl.ok) { if (pl.error === 'doc-not-found') { activeDoc = null; renderDocBar(); } bubble('assistant', '⚠ ' + err(pl.error)); return true; }
  const secPer = effProv() === 'local' ? pl.secPerPart : 8;
  const tq = fmtDur(pl.quickParts * secPer), tf = fmtDur(pl.parts * secPer);
  const buttons = [{ id: 'quick', cls: 'btn', label: t('doc.quick', { n: pl.quickParts, t: tq }) }];
  if (pl.parts > pl.quickParts) buttons.push({ id: 'full', cls: 'ghost', label: t('doc.full', { n: pl.parts, t: tf }) });
  buttons.push({ id: 'no', cls: 'ghost', label: t('doc.cancel') });
  const mode = await choose(t('doc.sumTitle', { name: activeDoc.name }), [t('doc.sumBody', { parts: pl.parts })], buttons);
  if (mode === 'no') { bubble('assistant', t('doc.cancelled')); return true; }
  docBusy = true; renderDocBar();
  const b = bubble('assistant', t('doc.sumRunning', { i: 0, n: mode === 'full' ? pl.parts : pl.quickParts, t: mode === 'full' ? tf : tq }));
  const off = api.onDocProgress((p) => {
    if (!p || !p.phase) return;
    b.textContent = p.phase === 'map' ? t('doc.sumRunning', { i: p.i, n: p.n, t: fmtDur(p.etaSec) }) : p.phase === 'reduce' ? t('doc.sumReduce', { i: p.i, n: p.n }) : t('doc.sumFinal');
  });
  let r;
  try { r = await api.docSummarize(activeDoc.id, mode, L, effProv()); } catch { r = { ok: false, error: 'engine-error' }; }
  if (typeof off === 'function') off();
  docBusy = false; renderDocBar();
  if (!r.ok) { b.textContent = '⚠ ' + err(r.error) + detailOf(r); return true; }
  const note = r.mode === 'full' ? t('doc.sumNoteFull', { t: r.totalParts }) : t('doc.sumNote', { u: r.usedParts, t: r.totalParts });
  const out = r.text + '\n\n' + note;
  setText(b, out); addCopy(b);
  cur.messages.push({ role: 'assistant', content: out });
  await saveSafe();
  return true;
}

// ---------- Conexiones con otras IA ----------
function provCard(p) {
  const row = mk('div', 'row');
  const head = mk('strong', '', provName(p.id) + '   ' + (p.ready ? t('prov.ready') : t('prov.notReady')));
  const warn = mk('p', '', p.local ? t('prov.warnLocal') : p.custom ? t('prov.warnCustom') : t('prov.warnCloud'));
  const f = (ph, val, type) => { const i = mk('input', 'f'); i.type = type || 'text'; i.placeholder = ph; if (val) i.value = val; i.autocomplete = 'off'; i.spellcheck = false; return i; };
  const key = p.needsKey || p.custom || p.local ? f(p.hasKey ? t('prov.keySaved') : t('prov.key'), '', 'password') : null;
  const base = p.local || p.custom ? f(t('prov.base'), p.base) : null;
  const model = f(p.hint ? t('prov.model') + ' · ' + p.hint : t('prov.model'), p.model);
  const dl = document.createElement('datalist'); dl.id = 'dl-' + p.id; model.setAttribute('list', dl.id);
  const status = mk('div', 'rev');
  const show = (r) => { status.textContent = r.ok === false ? '⚠ ' + err(r.error) + detailOf(r) : (r.text || ''); };
  const collect = () => { const d = { model: model.value }; if (base) d.base = base.value; if (key && key.value) d.key = key.value; return d; };
  let clr = null;
  const apply = (v) => { Object.assign(p, v); head.textContent = provName(p.id) + '   ' + (p.ready ? t('prov.ready') : t('prov.notReady')); if (key) { key.value = ''; key.placeholder = p.hasKey ? t('prov.keySaved') : t('prov.key'); } if (clr) clr.hidden = !p.hasKey; };
  const persist = async () => { const r = await api.providersSave(p.id, collect()); if (r.ok) { apply(r.provider); await refreshProviders(); } return r; };
  const acts = mk('div', 'acts');
  acts.appendChild(mk('button', 'ghost', t('prov.load'), async () => {
    status.textContent = t('prov.testing'); const s = await persist(); if (!s.ok) return show(s);
    const r = await api.providersModels(p.id); if (!r.ok) return show(r);
    dl.textContent = ''; for (const m of r.models) { const o = document.createElement('option'); o.value = m; dl.appendChild(o); }
    show({ text: t('prov.models', { n: r.models.length }) });
  }));
  acts.appendChild(mk('button', 'ghost', t('prov.test'), async () => {
    status.textContent = t('prov.testing'); const s = await persist(); if (!s.ok) return show(s);
    const r = await api.providersTest(p.id); if (r.ok === false) return show(r);
    show({ text: r.models === null || r.models === undefined ? t('prov.testOk0', { ms: r.ms }) : t('prov.testOk', { ms: r.ms, n: r.models }) });
  }));
  acts.appendChild(mk('button', 'btn', t('prov.save'), async () => { const s = await persist(); show(s.ok ? { text: s.provider.sessionOnly ? t('prov.sessionOnly') : t('prov.saved') } : s); }));
  clr = mk('button', 'ghost', t('prov.clear'), async () => {
    const r = await api.providersSave(p.id, { key: '' }); if (r.ok) { apply(r.provider); await refreshProviders(); }
    show(r.ok ? { text: t('prov.cleared') } : r);
  });
  clr.hidden = !p.hasKey;
  acts.appendChild(clr);
  row.append(head, warn);
  for (const x of [key, base, model]) if (x) row.appendChild(x);
  row.append(dl, acts, status);
  return row;
}

function coordCard() {
  const row = mk('div', 'row');
  row.appendChild(mk('strong', '', t('coord.title')));
  row.appendChild(mk('p', '', t('coord.help')));
  const srcs = ['local', ...provList.filter((p) => p.ready).map((p) => p.id)], status = mk('div', 'rev');
  if (srcs.length < 2) { row.append(mk('p', '', t('coord.needMore')), status); return row; }
  row.appendChild(mk('p', '', t('coord.members')));
  const boxes = srcs.map((id) => {
    const lab = document.createElement('label'); lab.className = 'chk';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = id; cb.checked = coord.members.includes(id);
    lab.append(cb, document.createTextNode(' ' + provName(id))); row.appendChild(lab); return cb;
  });
  for (const cb of boxes) cb.onchange = () => { if (boxes.filter((x) => x.checked).length > 4) cb.checked = false; };
  row.appendChild(mk('p', '', t('coord.judge')));
  const judge = mk('select', 'f');
  for (const id of srcs) { const o = document.createElement('option'); o.value = id; o.textContent = provName(id); judge.appendChild(o); }
  judge.value = srcs.includes(coord.judge) ? coord.judge : 'local';
  row.appendChild(judge);
  const acts = mk('div', 'acts');
  acts.appendChild(mk('button', 'btn', t('prov.save'), async () => {
    const members = boxes.filter((x) => x.checked).map((x) => x.value);
    if (members.length < 2) { status.textContent = '⚠ ' + t('coord.min'); return; }
    coord = { members, judge: judge.value };
    try { settings = await api.setSettings({ ...settings, coord }); } catch { /* se queda en memoria */ }
    await refreshProviders(); status.textContent = t('prov.saved');
  }));
  row.append(acts, status);
  return row;
}

async function openConnections() {
  await refreshProviders();
  $('mt').textContent = t('prov.cfg'); $('mb').textContent = ''; $('mf').textContent = '';
  for (const p of provList) $('mb').appendChild(provCard(p));
  $('mb').appendChild(coordCard());
  $('mf').appendChild(mk('button', 'ghost', t('close'), () => { $('modal').hidden = true; renderProvSelect(); }));
  $('modal').hidden = false;
}

// ---------- Ventana de permiso: nada sale a Internet sin que la persona acepte ----------
const mk = (tag, cls, txt, fn) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; if (fn) e.onclick = fn; return e; };
let webMode = false;

function ask(title, lines, opt = {}) {
  return new Promise((res) => {
    $('mt').textContent = title; $('mb').textContent = ''; $('mf').textContent = '';
    for (const l of lines) $('mb').appendChild(mk('p', '', l));
    let inp = null;
    if (opt.edit != null) { inp = mk('input', 'q'); inp.type = 'text'; inp.value = opt.edit; $('mb').appendChild(inp); }
    const done = (ok) => { $('modal').hidden = true; res({ ok, text: inp ? inp.value.trim() : '' }); };
    $('mf').append(mk('button', 'btn', opt.yes || t('allow'), () => done(true)), mk('button', 'ghost', opt.no || t('no'), () => done(false)));
    $('modal').hidden = false;
  });
}

async function webStep(text, pv = 'local') {
  const b = bubble('assistant', t('web.preparing'));
  let q = text.slice(0, 120);
  const c = await api.complete([
    { role: 'system', content: t('p.query') },
    { role: 'user', content: text }], 40, { provider: pv });
  if (c.ok && c.text) q = c.text.replace(/["\n]/g, ' ').trim().slice(0, 120) || q;
  const a = await ask(t('web.askTitle'), [t('web.askBody')], { edit: q, yes: t('search'), no: t('cancel') });
  if (!a.ok || !a.text) { b.textContent = t('web.cancelled'); return { ctx: '', sources: '' }; }
  b.textContent = t('web.searching', { q: a.text });
  const r = await api.webSearch(a.text);
  if (!r.ok) { b.textContent = '⚠ ' + err(r.error) + ' ' + t('web.noNet'); return { ctx: '', sources: '' }; }
  setText(b, t('web.results', { q: a.text }) + '\n' + r.results.map((x, i) => `[${i + 1}] ${x.title}\n    ${x.url}`).join('\n'));
  const ctx = t('p.webctx') + '\n' + r.results.map((x, i) => `[${i + 1}] ${x.title}: ${x.snippet}`).join('\n');
  return { ctx, sources: '\n\n' + t('web.sources') + '\n' + r.results.map((x, i) => `[${i + 1}] ${x.url}`).join('\n') };
}

async function send() {
  const text = $('input').value.trim();
  if (!text || busy) return;
  busy = true; $('send').disabled = true;
  try { await sendBody(text); }
  catch { bubble('assistant', '⚠ ' + t('e.unexpected')); }
  finally { generating = false; $('send').textContent = t('send'); busy = false; $('send').disabled = false; }
}

async function sendBody(text) {
  if (!cur) newChat();
  $('input').value = '';
  cur.messages.push({ role: 'user', content: text });
  if (cur.messages.length === 1) cur.title = text.slice(0, 40);
  bubble('user', text); renderList();
  const pv = provider, co = isCoord(pv) ? coordCfg() : null, eff = co ? co.judge : pv, limP = co ? limitProv() : pv;
  if (pv !== 'local' && !allowSel(pv)) { await pickProvider('local'); bubble('assistant', t('prov.local') + '.'); return; }
  const needLocal = co ? (co.members.includes('local') || co.judge === 'local') : pv === 'local';
  if (needLocal && !(await ensureAI())) return;
  if (activeDoc && activeDoc.parts > 1 && !activeDoc.full && isSummary(text)) { await summarizeDoc(); return; }
  let docText = '';
  if (activeDoc) {
    const c = await api.docContext(activeDoc.id, text, !!activeDoc.full, limP);
    if (c.ok) { docText = t(activeDoc.kind === 'card' ? 'p.card' : 'p.doc', { name: activeDoc.name }) + '\n\n' + c.text; if (c.noMatch) bubble('assistant', t('doc.noMatch')); }
    else { if (c.error === 'doc-not-found') { activeDoc = null; renderDocBar(); } bubble('assistant', '⚠ ' + err(c.error)); return; }
  }
  let web = { ctx: '', sources: '' };
  if (webMode) web = await webStep(text, eff);
  const sys = { role: 'system', content: t('p.system') + (docText ? '\n\n' + docText : '') + (web.ctx ? '\n\n' + web.ctx : '') };
  if (co) {                                    // Coordinador: varias IA a la vez
    const o2 = bubble('assistant', t('coord.progress', { done: 0, total: '…' }));
    const off = api.onCoordProgress((p) => { o2.textContent = t('coord.progress', { done: p.done, total: p.total }); });
    generating = true; $('send').textContent = t('stop'); $('send').disabled = false;
    let r; try { r = await api.coordRun([sys, ...cur.messages.slice(-20)], co, L); } catch { r = { ok: false, error: 'engine-error' }; }
    if (typeof off === 'function') off();
    generating = false; $('send').textContent = t('send');
    if (r.stopped) { o2.textContent = t('coord.stopped'); return; }
    if (!r.ok) { o2.textContent = '⚠ ' + err(r.error) + detailOf(r); return; }
    const txt = r.text + (web.sources || ''), cv = t('coord.via', { mode: t(co.mode === 'debate' ? 'coord.debate' : 'coord.consensus'), n: r.used });
    setText(o2, txt); addCopy(o2, cv);
    cur.messages.push({ role: 'assistant', content: txt, via: cv });
    await saveSafe();
    return;
  }
  const out = bubble('assistant', '…'); let acc = '';
  window.__tok = (tk) => { acc += tk; out.textContent = acc; $('msgs').scrollTop = 1e9; };
  generating = true; $('send').textContent = t('stop'); $('send').disabled = false;
  const r = await api.chat([sys, ...cur.messages.slice(-20)], { precise: !!docText, provider: pv });
  generating = false; $('send').textContent = t('send');
  if (r.error) acc += (acc ? '\n\n' : '') + '⚠ ' + err(r.error) + detailOf(r);
  if (acc && web.sources) acc += web.sources;
  const via = pv === 'local' ? '' : t('prov.via', { name: provName(pv) + (provView(pv) && provView(pv).model ? ' · ' + provView(pv).model : '') });
  setText(out, acc || t('noReply'));
  if (acc) addCopy(out, via);
  cur.messages.push(via ? { role: 'assistant', content: acc, via } : { role: 'assistant', content: acc });
  await saveSafe();
  if (speakOn && acc) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(acc); u.lang = L === 'es' ? 'es-ES' : 'en-US'; speechSynthesis.speak(u); }
}

// ---------- Actualizaciones de la app: preguntar, revisar con la IA, instalar a mano ----------
function showBanner(u) {
  const b = $('banner'); b.hidden = false; b.textContent = '';
  const t0 = mk('span', '', t('upd.new', { v: u.version }) + (u.notes ? ' — ' + u.notes : ''));
  const rev = mk('button', 'ghost', t('reviewByAI'), async () => {
    rev.disabled = true; t0.textContent = t('upd.reviewing');
    if (!(await ensureAI())) { rev.disabled = false; return; }
    const r = await api.complete([
      { role: 'system', content: t('p.updReview') },
      { role: 'user', content: t('p.updInfo', { v: u.version, n: u.notes || t('p.noNotes') }) }], 220);
    t0.textContent = t('upd.review', { r: r.ok ? r.text : err(r.error) }); rev.disabled = false;
  });
  const yes = mk('button', 'btn', t('install'), async () => {
    yes.disabled = true;
    const r = await api.installUpdate(u);
    if (!r.ok) { t0.textContent = '⚠ ' + err(r.error); yes.disabled = false; }
  });
  b.append(t0, rev, yes, mk('button', 'ghost', t('notNow'), () => { b.hidden = true; }));
}

async function checkApp() {
  const b = $('banner'); b.hidden = false; b.textContent = t('upd.searching');
  const r = await api.checkUpdates();
  if (r.version) showBanner(r);
  else { b.textContent = r.error ? '⚠ ' + err(r.error) : t('upd.latest'); setTimeout(() => { b.hidden = true; }, 6000); }
}

function askUpdateOnStart() {
  const b = $('banner'); b.hidden = false; b.textContent = '';
  b.append(mk('span', '', t('upd.askStart')),
    mk('button', 'btn', t('upd.now'), checkApp), mk('button', 'ghost', t('later'), () => { b.hidden = true; }));
}

// ---------- Modelos de IA: buscar, que la IA revise, descargar y usar (todo manual) ----------
const gb = (n) => (n / 2 ** 30).toFixed(1) + ' GB';
const stateOf = (s) => (T[L]['st.' + s] ? t('st.' + s) : s);

function renderModels(r) {
  const body = $('mb'); body.textContent = '';
  body.appendChild(mk('p', '', t('m.list', { s: t('m.src.' + r.source), r: r.ram })));
  for (const it of r.items) {
    const row = mk('div', 'row');
    const notes = noteOf(it.notes);
    row.appendChild(mk('strong', '', it.name + (it.file === r.active ? '  ' + t('m.inUse') : '')));
    row.appendChild(mk('p', '', (it.size ? gb(it.size) + ' · ' : '') + stateOf(it.state) + ' · ' + t('m.license') + ': ' + it.license));
    row.appendChild(mk('p', '', notes));
    const acts = mk('div', 'acts'), msg = mk('div', 'rev');
    acts.appendChild(mk('button', 'ghost', t('reviewByAI'), async () => {
      msg.textContent = t('m.reviewing');
      if (!(await ensureAI())) { msg.textContent = t('m.noAI'); return; }
      const c = await api.complete([
        { role: 'system', content: t('p.modelReview') },
        { role: 'user', content: t('p.modelInfo', { name: it.name, size: it.size ? gb(it.size) : t('unknown'), state: stateOf(it.state), lic: it.license, notes, ram: r.ram }) }], 220);
      msg.textContent = c.ok ? c.text : '⚠ ' + err(c.error);
    }));
    if (it.state === 'nuevo' || it.state === 'actualizacion') {
      acts.appendChild(mk('button', 'btn', it.state === 'nuevo' ? t('m.download') : t('m.update'), async () => {
        if (!confirm(t('m.confirmDl', { size: it.size ? gb(it.size) : t('unknown'), repo: it.repo }))) return;
        window.__mp = (p) => { msg.textContent = t('m.downloading', { p: Math.round(p * 100) }); };
        const d = await api.modelsDownload(it.id);
        if (d.ok) renderModels(await api.modelsCheck()); else msg.textContent = '⚠ ' + err(d.error);
      }));
    }
    if (['al-dia', 'actualizacion', 'instalado'].includes(it.state) && it.file !== r.active) {
      acts.appendChild(mk('button', 'btn', t('m.use'), async () => { await api.modelsUse(it.file); renderModels(await api.modelsCheck()); }));
    }
    row.append(acts, msg); body.appendChild(row);
  }
}

async function openModels() {
  const a = await ask(t('m.ask'), [t('m.askBody')], { yes: t('search'), no: t('cancel') });
  if (!a.ok) return;
  $('mt').textContent = t('m.title'); $('mb').textContent = t('m.checking'); $('mf').textContent = '';
  $('mf').appendChild(mk('button', 'ghost', t('close'), () => { $('modal').hidden = true; }));
  $('modal').hidden = false;
  const r = await api.modelsCheck();
  if (r.ok) renderModels(r); else $('mb').textContent = '⚠ ' + err(r.error);
}

async function init() {
  try { settings = await api.getSettings(); } catch { /* se usan los valores por defecto */ }
  applySettings();
  try { $('ver').textContent = 'Mi Claude PRO v' + (await api.getVersion()); } catch { /* sin versión */ }
  await resolveLang();
  try { chats = await api.loadChats(); } catch { chats = []; }
  cur = chats[0] || null;
  renderMsgs();
  provider = settings.provider || 'local';
  if (settings.coord) coord = { members: settings.coord.members || [], judge: settings.coord.judge || 'local' };
  await refreshProviders();
  $('prov').onchange = () => pickProvider($('prov').value);
  $('provcfg').onclick = openConnections;
  api.onToken((tk) => window.__tok && window.__tok(tk));
  api.onModelProgress((p) => window.__mp && window.__mp(p));
  api.onUpdateAvailable(showBanner);
  api.onUpdateStatus((s) => { const b = $('banner'); b.hidden = false; b.textContent = T[L]['us.' + s] ? t('us.' + s) : String(s); });
  $('new').onclick = newChat;
  $('send').onclick = () => (generating ? api.stop() : send());
  $('input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  $('theme').onclick = async () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; settings = await api.setSettings(settings); applySettings(); };
  $('bigger').onclick = async () => { settings.fontSize += 1; settings = await api.setSettings(settings); applySettings(); };
  $('smaller').onclick = async () => { settings.fontSize -= 1; settings = await api.setSettings(settings); applySettings(); };
  $('speak').onclick = () => { speakOn = !speakOn; $('speak').textContent = speakOn ? '🔊' : '🔈'; if (!speakOn) speechSynthesis.cancel(); };
  $('mic').onclick = toggleMic;
  $('attach').onclick = openDoc;
  $('upd').onclick = checkApp;
  $('models').onclick = openModels;
  $('web').onclick = () => { webMode = !webMode; $('web').classList.toggle('on', webMode); $('web').textContent = webMode ? '🌐 ' + t('yes') : '🌐'; };
  for (const v of ['auto', 'es', 'en']) $('lang-' + v).onclick = () => setLang(v);
  applyLang();
  askUpdateOnStart();
}

// ---------- Dictado por voz (whisper.cpp local) ----------
let rec = null, chunks = [], stream = null;
let micBusy = false;

async function toWav16k(blob) {
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const len = Math.ceil(buf.duration * 16000);
  const off = new OfflineAudioContext(1, len, 16000);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return out.buffer;
}

async function toggleMic() {
  const btn = $('mic');
  if (micBusy) return;
  if (rec) { rec.stop(); return; } // segunda pulsación: termina y transcribe
  const st = await api.voiceStatus();
  if (!st.engine) { bubble('assistant', '⚠ ' + err('voice-engine-missing')); return; }
  if (!st.model) {
    const b = bubble('assistant', t('v.downloading', { p: 0 }));
    const off = api.onVoiceProgress((p) => { b.textContent = t('v.downloading', { p: Math.round(p * 100) }); });
    const r = await api.voiceDownload();
    if (typeof off === 'function') off();
    b.textContent = r.ok ? t('v.ready') : '⚠ ' + err(r.error);
    return;
  }
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { bubble('assistant', '⚠ ' + t('v.nomic')); return; }
  chunks = []; rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = async () => {
    stream.getTracks().forEach((tr) => tr.stop());
    const blob = new Blob(chunks); rec = null; micBusy = true; btn.textContent = '⏳';
    try {
      const r = await api.transcribe(await toWav16k(blob));
      if (r.ok) $('input').value = ($('input').value + ' ' + r.text).trim();
      else bubble('assistant', '⚠ ' + err(r.error));
    } catch { bubble('assistant', '⚠ ' + t('v.fail')); }
    micBusy = false; btn.textContent = '🎤';
  };
  rec.start(); btn.textContent = '⏺';
}

init();
