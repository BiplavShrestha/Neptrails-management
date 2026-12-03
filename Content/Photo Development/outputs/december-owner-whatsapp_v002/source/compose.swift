import CoreGraphics
import CoreText
import Foundation

struct ExactTypography {
    let headline: CGFont
    let footer: CGFont

    init(folder: URL) {
        func read(_ filename: String) -> CGFont {
            let file = folder.appendingPathComponent(filename)
            guard let provider = CGDataProvider(url: file as CFURL), let font = CGFont(provider) else {
                fatalError("Could not load the exact font file: \(file.path)")
            }
            _ = CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
            return font
        }
        headline = read("Poppins-Bold.ttf")
        footer = read("Cabin.ttf")
        precondition(headline.postScriptName as String? == "Poppins-Bold")
        let footerFace = CTFontCreateWithGraphicsFont(footer, 24, nil, nil)
        precondition(CTFontCopyFamilyName(footerFace) as String == "Cabin")
    }

    func font(role: String, size: CGFloat) -> CTFont {
        let graphics = role == "Cabin" ? footer : headline
        return CTFontCreateWithGraphicsFont(graphics, size, nil, nil)
    }

    func inspect(_ line: CTLine, role: String, text: String, inkBox: CGRect) {
        let expected = role == "Cabin" ? footer : headline
        let requiredName = expected.postScriptName! as String
        var evidence = [[String: Any]]()
        for run in CTLineGetGlyphRuns(line) as! [CTRun] {
            let font = (CTRunGetAttributes(run) as NSDictionary).object(forKey: kCTFontAttributeName) as! CTFont
            let reported = CTFontCopyPostScriptName(font) as String
            let count = CTRunGetGlyphCount(run)
            var glyphIDs = [CGGlyph](repeating: 0, count: count)
            CTRunGetGlyphs(run, CFRange(location: 0, length: 0), &glyphIDs)
            precondition(reported == requiredName, "The text used \(reported) rather than \(requiredName): \(text)")
            precondition(!glyphIDs.contains(0), "A rendered glyph is missing: \(text)")
            evidence.append([
                "font": reported,
                "family": CTFontCopyFamilyName(font) as String,
                "glyph_count": count
            ])
        }
        precondition(!evidence.isEmpty)
        let record: [String: Any] = [
            "text": text, "role": role, "runs": evidence,
            "ink_box_xywh": [inkBox.minX, inkBox.minY, inkBox.width, inkBox.height]
        ]
        let output = try! JSONSerialization.data(withJSONObject: record, options: [.sortedKeys])
        print(String(data: output, encoding: .utf8)!)
    }
}

let exactTypography = ExactTypography(folder: URL(fileURLWithPath: CommandLine.arguments.last!))

import AppKit
import CoreGraphics
import CoreText
import ImageIO
import UniformTypeIdentifiers

struct Poster {
    let size: CGSize
    let story: Bool
    let context: CGContext
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let cream = CGColor(red: 1.0, green: 0.974, blue: 0.912, alpha: 1)
    let dark = CGColor(red: 0.034, green: 0.208, blue: 0.16, alpha: 1)
    let gold = CGColor(red: 0.552, green: 0.291, blue: 0.027, alpha: 1)
    let ochre = CGColor(red: 0.90, green: 0.60, blue: 0.15, alpha: 1)

    init(story: Bool) {
        self.story = story
        size = CGSize(width: 1080, height: story ? 1920 : 1350)
        context = CGContext(data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
                            bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.interpolationQuality = .high
    }

    func rect(_ x: CGFloat, _ top: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect {
        CGRect(x: x, y: size.height - top - h, width: w, height: h)
    }

    func text(_ value: String, top: CGFloat, fontSize: CGFloat, color: CGColor,
              maxWidth: CGFloat = 912, fontName: String = "Poppins-Bold") {
        var sizeToUse = fontSize
        var baselineFont: CTFont
        var line: CTLine
        var width: CGFloat
        repeat {
            baselineFont = exactTypography.font(role: fontName, size: sizeToUse)
            let s = NSAttributedString(string: value, attributes: [
                kCTFontAttributeName as NSAttributedString.Key: baselineFont,
                kCTForegroundColorAttributeName as NSAttributedString.Key: color
            ])
            line = CTLineCreateWithAttributedString(s)
            width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
            sizeToUse -= 1
        } while width > maxWidth && sizeToUse >= 24
        context.textMatrix = .identity
        let ink = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
        let left = (size.width-ink.width)/2-ink.minX
        let baseline = size.height-top-ink.maxY
        let inkBox = CGRect(x:left+ink.minX,y:top,width:ink.width,height:ink.height)
        exactTypography.inspect(line, role: fontName, text: value, inkBox: inkBox)
        context.textPosition = CGPoint(x:left, y:baseline)
        CTLineDraw(line, context)
    }

    func terrain() {
        context.setFillColor(cream)
        context.fill(rect(0, 0, size.width, size.height))
        let contour = CGColor(red: 0.67, green: 0.48, blue: 0.23, alpha: 0.22)
        context.setStrokeColor(contour)
        context.setLineWidth(1.45)
        for (cx, top, flip) in [(CGFloat(1), CGFloat(74), CGFloat(1)), (CGFloat(1079), CGFloat(62), CGFloat(-1)),
                                (CGFloat(11), size.height - 43, CGFloat(1)),
                                (CGFloat(1074), size.height - 28, CGFloat(-1))] {
            for i in 0..<9 {
                let r = CGFloat(i) * 24 + 34
                let cy = size.height - top
                let line = CGMutablePath()
                line.move(to: CGPoint(x: cx - flip * 92, y: cy + r * 0.54))
                line.addCurve(to: CGPoint(x: cx + flip * r, y: cy + r * 0.12),
                              control1: CGPoint(x: cx + flip * r * 0.23, y: cy + r * 0.95),
                              control2: CGPoint(x: cx + flip * r * 0.82, y: cy + r * 0.83))
                line.addCurve(to: CGPoint(x: cx - flip * 102, y: cy - r * 0.67),
                              control1: CGPoint(x: cx + flip * r * 1.29, y: cy - r * 0.58),
                              control2: CGPoint(x: cx + flip * r * 0.53, y: cy - r * 0.90))
                context.addPath(line)
                context.strokePath()
            }
        }
    }

    func photo(_ image: CGImage, top: CGFloat, height: CGFloat) {
        let frame = rect(61, top, 958, height)
        let path = CGPath(roundedRect: frame, cornerWidth: 39, cornerHeight: 39, transform: nil)
        context.saveGState()
        context.addPath(path)
        context.clip()
        let scale = max(frame.width / CGFloat(image.width), frame.height / CGFloat(image.height))
        let w = CGFloat(image.width) * scale
        let h = CGFloat(image.height) * scale
        context.draw(image, in: CGRect(x: frame.midX - w/2, y: frame.midY - h/2, width: w, height: h))
        context.restoreGState()
        context.addPath(path)
        context.setLineWidth(3)
        context.setStrokeColor(ochre)
        context.strokePath()
    }

    func design(art: CGImage, logo: CGImage, lines: [String], subtitle: String, footer: String, owner: Bool) {
        terrain()
        let logoWidth: CGFloat = 350
        let logoHeight = CGFloat(logo.height) * logoWidth / CGFloat(logo.width)
        context.draw(logo, in: rect((size.width-logoWidth)/2, story ? 260 : 57, logoWidth, logoHeight))
        let ruleY: CGFloat = story ? 363 : 149
        let rule = CGPath(roundedRect: rect(501, ruleY, 78, 5), cornerWidth: 2, cornerHeight: 2, transform: nil)
        context.addPath(rule)
        context.setFillColor(ochre)
        context.fillPath()

        let first: CGFloat = story ? 390 : 174
        for (i,line) in lines.enumerated() {
            text(line, top: first + CGFloat(i)*123, fontSize: 88, color: i == 0 ? dark : gold)
        }
        photo(art, top: story ? 650 : 420, height: 745)
        let bottom: CGFloat = story ? 1482 : 1216
        let pillW: CGFloat = owner ? 584 : 518
        let pill = CGPath(roundedRect: rect((size.width-pillW)/2, bottom, pillW, 88), cornerWidth: 44, cornerHeight: 44, transform: nil)
        context.addPath(pill)
        context.setFillColor(dark)
        context.fillPath()
        text(footer, top: bottom + 15, fontSize: owner ? 44 : 47, color: cream,
             maxWidth: pillW - 56, fontName: "Cabin")
    }
}

func loadImage(_ file: String) -> CGImage {
    let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: file) as CFURL, nil)!
    return CGImageSourceCreateImageAtIndex(src, 0, nil)!
}

func save(_ image: CGImage, at path: String, format: UTType) {
    let url = URL(fileURLWithPath: path) as CFURL
    let dst = CGImageDestinationCreateWithURL(url, format.identifier as CFString, 1, nil)!
    let opts = [kCGImageDestinationLossyCompressionQuality: 0.94] as CFDictionary
    CGImageDestinationAddImage(dst, image, opts)
    guard CGImageDestinationFinalize(dst) else { fatalError("Could not write image: " + path) }
}

if CommandLine.arguments.count < 9 { fatalError("art logo format output-prefix line-1 line-2 subtitle footer") }
let a = CommandLine.arguments
let story = a[3] == "story"
let canvas = Poster(story: story)
canvas.design(art: loadImage(a[1]), logo: loadImage(a[2]), lines: [a[5], a[6]], subtitle: a[7],
              footer: a[8], owner: a[8] != "neptrails.com")
let art = canvas.context.makeImage()!
save(art, at: a[4] + ".png", format: .png)
save(art, at: a[4] + ".jpg", format: .jpeg)
