# Instalación

Probado en **macOS 15.7.7, Mac Intel (i5-8257U, 8 GB RAM)**. Todo queda dentro de la carpeta del proyecto: no se instala ni se reemplaza nada a nivel global.

## Requisitos

| Requisito | Versión | Cómo comprobar |
|---|---|---|
| Node.js | ≥ 22.13 (probado con 26.13) | `node -v` |
| Xcode Command Line Tools | cualquiera reciente (clang, swiftc, git) | `xcode-select -p` |
| cmake | ≥ 3.20 | `cmake --version` (`brew install cmake` si falta) |
| Espacio en disco | ~1.5 GB (dependencias, modelo, navegador) + medios | `df -h ~` |

No hace falta Python, ni FFmpeg del sistema, ni GPU.

> **Si tienes varias versiones de Node** (p. ej. Homebrew + instalador oficial): `which -a node` muestra todas; el proyecto usa la primera del `PATH`. Para aislarlo sin cambiar el sistema puedes usar `nvm`/`fnm` con el archivo `.nvmrc` del proyecto. No actualices Node globalmente sin revisar otros proyectos.

## Pasos

```bash
cd ~/Desktop/creator-studio
npm install            # dependencias (incluye FFmpeg/FFprobe de Remotion)
npm run setup          # whisper.cpp + modelo, detector de rostros, navegador de render, BD, .env
npm run app:build      # compila la interfaz web
```

`npm run setup` hace, en orden:

1. Verifica Node y el FFmpeg incluido.
2. Copia las fuentes **Inter** y **DM Serif Display** (licencia OFL) a `public/fonts`.
3. Clona y compila **whisper.cpp v1.9.5** en `vendor/` (AVX2, sin Metal) y descarga `models/ggml-base-q5_1.bin` (57 MB).
4. Compila `bin/face-detect` (Swift + Apple Vision).
5. Descarga `chrome-headless-shell 157` dentro de `node_modules/.remotion` (≈95 MB).
6. Crea la base SQLite y `.env` a partir de `.env.example`.

## Configurar Pexels (gratuito)

1. Crea una cuenta en <https://www.pexels.com/join/>.
2. Solicita tu clave en <https://www.pexels.com/api/new/> (describe el uso: "edición de videos educativos propios").
3. Pégala en `.env`:

   ```
   PEXELS_API_KEY=tu_clave
   ```

`.env` está en `.gitignore`: la clave nunca se sube a Git. Sin clave, el sistema funciona igualmente (presentador + gráficos) y registra la limitación.

## Modelos de Whisper

| Modelo | Tamaño | Velocidad en i5 Intel | Calidad en español |
|---|---|---|---|
| `base-q5_1` (por defecto) | 57 MB | ~0.3× tiempo real | aceptable; puede perder signos `¿?` |
| `small-q5_1` (recomendado si el tiempo no apremia) | 181 MB | ~1× tiempo real | notablemente mejor |
| `medium-q5_0` | 514 MB | ~3× tiempo real | muy buena; usa ~1.5 GB RAM |

```bash
scripts/setup-whisper.sh small-q5_1
# y en .env:
WHISPER_MODEL=small-q5_1
```

También se puede fijar por proyecto en `project.json → settings.whisper.model`.

## Música

Coloca pistas **con licencia que te permita usarlas** en `library/music/` y descríbelas en `library/music/library.json` (ver `library.example.json`). Las pistas sin licencia declarada se ignoran. No se descarga música de plataformas de streaming.

## Actualizar dependencias

```bash
npm outdated
npm install remotion@X @remotion/renderer@X @remotion/bundler@X @remotion/cli@X   # mismas versiones exactas
npm run typecheck && npm test && npm run test:e2e
```

- Remotion: todas sus piezas deben tener **la misma versión**. Tras actualizar, si el render se queda en "Waiting for root component", prueba otra `CHROME_HEADLESS_VERSION` (ver TROUBLESHOOTING).
- whisper.cpp: `WHISPER_CPP_VERSION=v1.x.y scripts/setup-whisper.sh` tras borrar `vendor/whisper.cpp`.
- Licencia de Remotion: gratuita para personas y empresas de hasta 3 empleados; revisa <https://remotion.dev/license> si tu situación cambia.
