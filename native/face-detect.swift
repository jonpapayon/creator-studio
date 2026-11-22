// Detector de rostros local usando Apple Vision (incluido en macOS, sin red ni GPU dedicada).
// Uso: face-detect <video> [intervalo_segundos=0.5]
// Salida (stdout): JSON {"duration":..,"samples":[{"t":..,"faces":[{"x":..,"y":..,"w":..,"h":..,"c":..}]}]}
// Coordenadas normalizadas 0-1 con origen arriba-izquierda.
import AVFoundation
import Foundation
import Vision

let args = CommandLine.arguments
guard args.count >= 2 else {
  FileHandle.standardError.write("uso: face-detect <video> [intervalo]\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: args[1])
let interval = args.count >= 3 ? (Double(args[2]) ?? 0.5) : 0.5

let asset = AVURLAsset(url: url)
let semaphore = DispatchSemaphore(value: 0)
var durationSec = 0.0
Task {
  if let d = try? await asset.load(.duration) { durationSec = CMTimeGetSeconds(d) }
  semaphore.signal()
}
semaphore.wait()
if durationSec <= 0 {
  FileHandle.standardError.write("no se pudo leer la duración\n".data(using: .utf8)!)
  exit(1)
}

let generator = AVAssetImageGenerator(asset: asset)
generator.appliesPreferredTrackTransform = true
generator.requestedTimeToleranceBefore = CMTime(seconds: 0.2, preferredTimescale: 600)
generator.requestedTimeToleranceAfter = CMTime(seconds: 0.2, preferredTimescale: 600)

var out: [[String: Any]] = []
var t = 0.0
var processed = 0
let total = Int(durationSec / interval)
while t < durationSec {
  let time = CMTime(seconds: t, preferredTimescale: 600)
  var faces: [[String: Double]] = []
  if let cg = try? generator.copyCGImage(at: time, actualTime: nil) {
    let request = VNDetectFaceRectanglesRequest()
    let handler = VNImageRequestHandler(cgImage: cg, options: [:])
    try? handler.perform([request])
    for obs in request.results ?? [] {
      let b = obs.boundingBox
      faces.append([
        "x": Double(b.origin.x),
        "y": Double(1.0 - b.origin.y - b.size.height),
        "w": Double(b.size.width),
        "h": Double(b.size.height),
        "c": Double(obs.confidence),
      ])
    }
  }
  out.append(["t": t, "faces": faces])
  processed += 1
  if processed % 10 == 0 {
    FileHandle.standardError.write("progress \(processed)/\(total)\n".data(using: .utf8)!)
  }
  t += interval
}

let result: [String: Any] = ["duration": durationSec, "interval": interval, "samples": out]
let data = try JSONSerialization.data(withJSONObject: result, options: [])
FileHandle.standardOutput.write(data)
