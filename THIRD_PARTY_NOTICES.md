# Componentes de terceros / Third-party components

Mi Claude PRO usa estos componentes. Cada uno tiene su propia licencia.
Mi Claude PRO uses these components. Each one has its own license.

| Componente / Component | Para qué sirve / What for | Licencia / License |
|---|---|---|
| Electron | Ventana y aplicación de escritorio / Desktop app shell | MIT |
| llama.cpp (`llama-server`) | Motor de IA local / Local AI engine | MIT |
| whisper.cpp | Dictado por voz local / Local voice dictation | MIT |
| pdf.js (`pdfjs-dist`) | Leer PDF / Read PDF files | Apache-2.0 |
| mammoth | Leer Word (.docx) / Read Word files | BSD-2-Clause |
| JSZip | Leer ZIP, EPUB, Excel, PowerPoint / Read ZIP-based files | MIT (doble licencia MIT o GPL-3.0; se usa bajo MIT / dual MIT or GPL-3.0, used under MIT) |
| yauzl | Leer ZIP grandes desde el disco / Read large ZIP files from disk | MIT |
| electron-builder | Crear el instalador (solo al compilar) / Build the installer (build time only) | MIT |

## Modelos de IA / AI models

Los modelos **no** forman parte del código y se descargan aparte. Cada uno tiene su licencia:
Models are **not** part of the code and are downloaded separately. Each has its own license:

| Modelo / Model | Licencia / License |
|---|---|
| Qwen2.5 1.5B Instruct (GGUF) | Apache-2.0 |
| **Qwen2.5 3B Instruct (GGUF)** (modelo por defecto / default model) | **Qwen Research License**: no es Apache-2.0; lee sus condiciones antes de un uso comercial / not Apache-2.0; read its terms before commercial use |
| Whisper `small` cuantizado (voz) / quantized Whisper `small` (voice) | MIT |

## Servicios en línea (solo con tu permiso) / Online services (only with your permission)

GitHub (actualizaciones / updates), Hugging Face (modelos / models), DuckDuckGo y Wikipedia (búsqueda web / web search).
Solo si tú las configuras / Only if you set them up: Anthropic (Claude), Google (Gemini), OpenAI (ChatGPT), xAI (Grok), Ollama, y cualquier servidor compatible con OpenAI / and any OpenAI-compatible server.
Aplican sus propias condiciones de uso / Their own terms of use apply.
