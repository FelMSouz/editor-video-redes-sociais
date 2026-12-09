import argparse
import json
from pathlib import Path

from faster_whisper import WhisperModel


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Transcreve áudio com faster-whisper.")
    parser.add_argument("--audio", type=Path, required=True)
    parser.add_argument("--source-name", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--device", choices=("cpu", "cuda"), required=True)
    parser.add_argument("--json", dest="json_path", type=Path, required=True)
    parser.add_argument("--srt", dest="srt_path", type=Path, required=True)
    return parser.parse_args()


def format_srt_timestamp(seconds: float) -> str:
    milliseconds = max(0, round(seconds * 1000))
    hours, remainder = divmod(milliseconds, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    whole_seconds, milliseconds = divmod(remainder, 1000)
    return f"{hours:02}:{minutes:02}:{whole_seconds:02},{milliseconds:03}"


def main() -> None:
    args = parse_args()
    compute_type = "int8" if args.device == "cpu" else "float16"
    model = WhisperModel(args.model, device=args.device, compute_type=compute_type)
    segments, info = model.transcribe(
        str(args.audio),
        language="pt",
        word_timestamps=True,
    )

    serialized_segments = []
    srt_entries = []
    for segment in segments:
        text = segment.text.strip()
        words = [
            {
                "start": word.start,
                "end": word.end,
                "text": word.word,
                "probability": word.probability,
            }
            for word in (segment.words or [])
        ]
        serialized_segments.append(
            {
                "id": segment.id,
                "start": segment.start,
                "end": segment.end,
                "text": text,
                "words": words,
            }
        )
        if text:
            end = max(segment.end, segment.start + 0.001)
            srt_entries.append(
                "\n".join(
                    (
                        str(len(srt_entries) + 1),
                        f"{format_srt_timestamp(segment.start)} --> {format_srt_timestamp(end)}",
                        text,
                    )
                )
            )

    transcript = {
        "sourceVideo": args.source_name,
        "model": args.model,
        "language": info.language,
        "languageProbability": info.language_probability,
        "duration": info.duration,
        "segments": serialized_segments,
    }
    args.json_path.write_text(
        json.dumps(transcript, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    args.srt_path.write_text("\n\n".join(srt_entries) + ("\n" if srt_entries else ""), encoding="utf-8")
    print(f"Transcrição concluída: {len(serialized_segments)} segmentos.")


if __name__ == "__main__":
    main()
