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
