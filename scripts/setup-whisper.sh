#!/usr/bin/env bash
# Compila whisper.cpp desde el código fuente en ./vendor y descarga un modelo cuantizado en ./models.
# Uso: scripts/setup-whisper.sh [modelo]   (por defecto base-q5_1; ej. small-q5_1, medium-q5_0)
# No modifica nada fuera del proyecto.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${WHISPER_CPP_VERSION:-v1.9.5}"
MODEL="${1:-base-q5_1}"
mkdir -p vendor models
if [ ! -d vendor/whisper.cpp ]; then
  git clone --depth 1 --branch "$VERSION" https://github.com/ggml-org/whisper.cpp.git vendor/whisper.cpp
fi
if [ ! -x vendor/whisper.cpp/build/bin/whisper-cli ]; then
  cmake -S vendor/whisper.cpp -B vendor/whisper.cpp/build -DCMAKE_BUILD_TYPE=Release \
    -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DGGML_METAL=OFF -DGGML_NATIVE=ON -DBUILD_SHARED_LIBS=OFF
  cmake --build vendor/whisper.cpp/build -j 4 --config Release --target whisper-cli
fi
if [ ! -f "models/ggml-$MODEL.bin" ]; then
  curl -fL --progress-bar "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$MODEL.bin" -o "models/ggml-$MODEL.bin.part"
  mv "models/ggml-$MODEL.bin.part" "models/ggml-$MODEL.bin"
fi
vendor/whisper.cpp/build/bin/whisper-cli --help 2>&1 | head -3 || true
ls -lh models/
