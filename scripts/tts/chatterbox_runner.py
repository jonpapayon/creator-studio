"""
Chatterbox Multilingual (Resemble AI, MIT) para el Natural Voice Engine de Creator Studio.

Carga el modelo una vez y genera todas las frases de un trabajo:
    python chatterbox_runner.py job.json
job.json = {"reference": "voz.wav", "language": "es", "outDir": "...", "flowSteps": 20,
            "items": [{"id": "...", "text": "...", "exaggeration": 0.5, "cfg_weight": 0.5,
                       "temperature": 0.8, "seed": 7}]}
Escribe <outDir>/<id>.wav (24 kHz) y una línea «PROGRESS i/n» por frase en stdout.
El audio lleva la marca de agua imperceptible de Resemble (Perth), como exige el modelo.
"""
import functools
import json
import os
import sys
import time

import torch

# Los pesos se publicaron guardados en CUDA: en CPU hay que mapearlos al cargarlos
_load = torch.load
torch.load = functools.partial(_load, map_location=torch.device("cpu"))
torch.set_num_threads(int(os.environ.get("CHATTERBOX_THREADS", max(1, (os.cpu_count() or 2) // 2))))

import torchaudio  # noqa: E402
from chatterbox.mtl_tts import ChatterboxMultilingualTTS  # noqa: E402


def main() -> None:
    job = json.load(open(sys.argv[1], encoding="utf-8"))
    os.makedirs(job["outDir"], exist_ok=True)
    t0 = time.time()
    model = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
    print(f"LOADED {time.time() - t0:.1f}", flush=True)
    # Pasos de refinado del audio (flow matching): el modelo usa 10 fijos; 20 dan un timbre más limpio
    steps = int(job.get("flowSteps", 10))
    if steps != 10:
        decoder = model.s3gen.flow.decoder
        original = decoder.forward

        def forward(*a, **k):
            k["n_timesteps"] = steps
            return original(*a, **k)

        decoder.forward = forward
    items = job["items"]
    for i, it in enumerate(items):
        torch.manual_seed(int(it.get("seed", 7)))
        wav = model.generate(
            it["text"],
            language_id=job.get("language", "es"),
            audio_prompt_path=job.get("reference"),
            exaggeration=float(it.get("exaggeration", 0.5)),
            cfg_weight=float(it.get("cfg_weight", 0.5)),
            temperature=float(it.get("temperature", 0.8)),
        )
        out = os.path.join(job["outDir"], f"{it['id']}.wav")
        torchaudio.save(out + ".part.wav", wav, model.sr)
        os.replace(out + ".part.wav", out)
        print(f"PROGRESS {i + 1}/{len(items)}", flush=True)


if __name__ == "__main__":
    main()
