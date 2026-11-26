// Local video compositor. Uses the macOS frameworks included with the OS.
// Frames are piped to the free FFmpeg software encoder.
import Foundation
import AppKit
import CoreText
import ImageIO
import UniformTypeIdentifiers

struct Scene: Decodable { let asset_id: String; let caption: String; let path: String }
struct Plan: Decodable {
    let duration: Double; let fps: Int32; let width: Int; let height: Int
    let title: String; let eyebrow: String; let tagline: String; let brand: String
    let scenes: [Scene]
}

enum RenderError: Error { case failed(String) }
func require(_ ok: Bool, _ message: String) throws {
    if !ok { throw RenderError.failed(message) }
}
func ease(_ value: Double) -> Double {
    let x = min(1.0, max(0.0, value)); return x * x * (3.0 - 2.0 * x)
}
func loadImage(_ path: String) throws -> CGImage {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw RenderError.failed("Cannot load image: \(path)")
    }
    return image
}
func savePNG(_ image: CGImage, _ path: URL) throws {
    guard let target = CGImageDestinationCreateWithURL(path as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw RenderError.failed("Cannot write preview")
    }
    CGImageDestinationAddImage(target, image, nil)
    try require(CGImageDestinationFinalize(target), "Failed to finish PNG")
}

final class Compositor {
    let plan: Plan
    let images: [CGImage]
    let w: CGFloat
    let h: CGFloat
    let green = CGColor(red: 0.025, green: 0.105, blue: 0.09, alpha: 1)
    let gold = CGColor(red: 0.98, green: 0.70, blue: 0.16, alpha: 1)

    init(_ plan: Plan) throws {
        self.plan = plan; w = CGFloat(plan.width); h = CGFloat(plan.height)
        images = try plan.scenes.map { try loadImage($0.path) }
    }

    func rect(_ x: CGFloat, _ top: CGFloat, _ width: CGFloat, _ height: CGFloat) -> CGRect {
        CGRect(x: x, y: h - top - height, width: width, height: height)
    }

    func text(_ ctx: CGContext, _ value: String, _ top: CGFloat, _ size: CGFloat,
              _ alpha: CGFloat = 1, _ latin: Bool = false, _ color: NSColor = .white) {
        let font = latin ? NSFont.systemFont(ofSize: size, weight: .semibold)
                         : (NSFont(name: "Devanagari Sangam MN", size: size) ?? NSFont.systemFont(ofSize: size, weight: .medium))
        let attributes: [NSAttributedString.Key: Any] = [
            .font: font, .foregroundColor: color.withAlphaComponent(alpha),
            .kern: latin && size < 35 ? 3.0 : 0.0
        ]
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: value, attributes: attributes))
        let bounds = CTLineGetBoundsWithOptions(line, [.useGlyphPathBounds])
        ctx.textMatrix = .identity
        ctx.textPosition = CGPoint(x: (w - bounds.width) / 2 - bounds.minX, y: h - top - bounds.maxY)
        CTLineDraw(line, ctx)
    }

    func layer(_ ctx: CGContext, _ index: Int, _ time: Double, _ opacity: CGFloat) {
        let segment = plan.duration / Double(images.count)
        let progress = ease((time - Double(index) * segment) / segment)
        ctx.saveGState()
        ctx.setAlpha(opacity)
        ctx.beginTransparencyLayer(auxiliaryInfo: nil)

        let colors = [
            CGColor(red: 0.025, green: 0.125, blue: 0.10, alpha: 1),
            CGColor(red: 0.045, green: 0.19, blue: 0.15, alpha: 1),
            CGColor(red: 0.012, green: 0.065, blue: 0.055, alpha: 1)
        ] as CFArray
        if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 0.48, 1]) {
            ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: h), end: CGPoint(x: w, y: 0), options: [])
        }

        let card = rect(54, 430, w - 108, w - 108)
        let cardPath = CGPath(roundedRect: card, cornerWidth: 32, cornerHeight: 32, transform: nil)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 35, color: CGColor(gray: 0, alpha: 0.45))
        ctx.addPath(cardPath); ctx.setFillColor(green); ctx.fillPath()
        ctx.restoreGState()
        ctx.saveGState()
        ctx.addPath(cardPath); ctx.clip()
        let zoom = CGFloat(1.005 + progress * 0.030)
        let iw = card.width * zoom; let ih = card.height * zoom
        let dx = CGFloat(index % 2 == 0 ? progress - 0.5 : 0.5 - progress) * 5
        ctx.interpolationQuality = .high
        ctx.draw(images[index], in: CGRect(x: card.midX - iw / 2 + dx, y: card.midY - ih / 2, width: iw, height: ih))
        ctx.restoreGState()
        ctx.addPath(cardPath)
        ctx.setStrokeColor(CGColor(gray: 1, alpha: 0.22)); ctx.setLineWidth(1.5); ctx.strokePath()

        text(ctx, plan.scenes[index].caption, 1502, 54)
        ctx.endTransparencyLayer()
        ctx.restoreGState()
    }

    func draw(_ ctx: CGContext, at time: Double) {
        ctx.setFillColor(green); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        let segment = plan.duration / Double(images.count)
        let index = min(images.count - 1, Int(time / segment))
        let local = time - Double(index) * segment
        if index > 0 && local < 0.55 {
            layer(ctx, index - 1, time, 1)
            layer(ctx, index, time, CGFloat(ease(local / 0.55)))
        } else { layer(ctx, index, time, 1) }

        ctx.setFillColor(gold)
        ctx.fill(rect(w / 2 - 58, 178, 116, 4))
        text(ctx, plan.eyebrow, 230, 25, 0.75, true)
        text(ctx, plan.title, 294, 76)
        text(ctx, plan.tagline, 1598, 32, 0.65)
        text(ctx, plan.brand, 1724, 50, 1, true)

        let barWidth: CGFloat = 146; let gap: CGFloat = 18
        let total = CGFloat(images.count) * barWidth + CGFloat(images.count - 1) * gap
        for item in 0..<images.count {
            let track = rect((w - total) / 2 + CGFloat(item) * (barWidth + gap), 1840, barWidth, 5)
            ctx.setFillColor(CGColor(gray: 1, alpha: 0.16)); ctx.fill(track)
            let fraction = min(1, max(0, (time - Double(item) * segment) / segment))
            ctx.setFillColor(gold)
            ctx.fill(CGRect(x: track.minX, y: track.minY, width: track.width * CGFloat(fraction), height: track.height))
        }
        let visibility = min(ease(time / 0.35), ease((plan.duration - time) / 0.55))
        ctx.setFillColor(CGColor(red: 0.025, green: 0.105, blue: 0.09, alpha: CGFloat(1 - visibility)))
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    }
}

@main struct Renderer {
    static func main() throws {
        let args = CommandLine.arguments
        try require(args.count == 5, "Usage: render PLAN.json MUSIC.wav OUTPUT_DIR FFMPEG")
        let plan = try JSONDecoder().decode(Plan.self, from: Data(contentsOf: URL(fileURLWithPath: args[1])))
        try require(plan.duration == 15 && plan.fps == 30 && plan.width == 1080 && plan.height == 1920, "Expected the 15-second 1080x1920 plan")
        try require(plan.scenes.count == 4, "Expected four source scenes")
        let folder = URL(fileURLWithPath: args[3], isDirectory: true)
        let final = folder.appendingPathComponent("neptrails-travel-15s.mp4")
        try require(!FileManager.default.fileExists(atPath: final.path), "Final video exists; select a new output version")
        let compositor = try Compositor(plan)
        let encoder = Process()
        encoder.executableURL = URL(fileURLWithPath: args[4])
        encoder.arguments = [
            "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra",
            "-s", "1080x1920", "-framerate", "30", "-i", "pipe:0", "-i", args[2],
            "-map", "0:v:0", "-map", "1:a:0", "-c:v", "libx264", "-preset", "fast", "-crf", "19",
            "-threads", "4", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-t", "15",
            "-movflags", "+faststart", final.path
        ]
        let pipe = Pipe()
        encoder.standardInput = pipe
        encoder.standardOutput = FileHandle.nullDevice
        let logURL = folder.appendingPathComponent("encode.log")
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        let log = try FileHandle(forWritingTo: logURL)
        defer { try? log.close() }
        encoder.standardError = log
        try encoder.run()
        let byteCount = plan.width * plan.height * 4
        let pixels = UnsafeMutableRawPointer.allocate(byteCount: byteCount, alignment: 64)
        defer { pixels.deallocate() }
        let frameCount = Int(plan.duration * Double(plan.fps))
        do {
            for frame in 0..<frameCount {
                try autoreleasepool {
                    let info = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
                    guard let context = CGContext(data: pixels, width: plan.width, height: plan.height,
                                                  bitsPerComponent: 8, bytesPerRow: plan.width * 4,
                                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: info) else {
                        throw RenderError.failed("No graphics context")
                    }
                    compositor.draw(context, at: Double(frame) / Double(plan.fps))
                    context.flush()
                    try pipe.fileHandleForWriting.write(contentsOf: Data(bytesNoCopy: pixels, count: byteCount, deallocator: .none))
                }
                if frame % 90 == 0 { print("Rendered \(frame)/\(frameCount) frames"); fflush(stdout) }
            }
            try pipe.fileHandleForWriting.close()
            encoder.waitUntilExit()
        } catch {
            try? pipe.fileHandleForWriting.close()
            if encoder.isRunning { encoder.terminate() }
            throw error
        }
        try require(encoder.terminationStatus == 0, "FFmpeg encode failed; see encode.log")
        print("Exported: \(final.path)")
    }
}
