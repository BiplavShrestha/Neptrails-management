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

import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

func rgb(_ r: Int, _ g: Int, _ b: Int) -> CGColor {
    CGColor(red: CGFloat(r)/255, green: CGFloat(g)/255, blue: CGFloat(b)/255, alpha: 1)
}

struct Design {
    let topic: String
    let story: Bool
    let context: CGContext
    let width: CGFloat = 1080
    let height: CGFloat
    let cream = rgb(251, 246, 232)
    let ink = rgb(9, 65, 50)
    let gold = rgb(152, 92, 7)
    let ochre = rgb(235, 177, 65)

    init(topic: String, format: String) {
        self.topic = topic
        story = format == "story"
        height = story ? 1920 : 1350
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
        context = CGContext(data: nil, width: 1080, height: Int(height), bitsPerComponent: 8,
                            bytesPerRow: 0, space: colorSpace, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.interpolationQuality = .high
    }

    func rect(_ x: CGFloat, _ top: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect {
        CGRect(x: x, y: height - top - h, width: w, height: h)
    }

    func filled(_ box: CGRect, _ color: CGColor, radius: CGFloat = 0) {
        context.setFillColor(color)
        if radius == 0 { context.fill(box); return }
        context.addPath(CGPath(roundedRect: box, cornerWidth: radius, cornerHeight: radius, transform: nil))
        context.fillPath()
    }

    func centeredText(_ value: String, top: CGFloat, size: CGFloat, color: CGColor,
                      maxWidth: CGFloat = 945, face: String = "Poppins-Bold") {
        var pointSize = size
        var line: CTLine
        var font: CTFont
        var lineWidth: CGFloat
        repeat {
            font = exactTypography.font(role: face, size: pointSize)
            line = CTLineCreateWithAttributedString(NSAttributedString(string: value, attributes: [
               kCTFontAttributeName as NSAttributedString.Key: font,
               kCTForegroundColorAttributeName as NSAttributedString.Key: color,
            ]))
            lineWidth = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
            pointSize -= 1
        } while lineWidth > maxWidth && pointSize >= 22
        context.textMatrix = .identity
        let ink = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
        let left = (width-ink.width)/2-ink.minX
        let baseline = height-top-ink.maxY
        let inkBox = CGRect(x:left+ink.minX,y:top,width:ink.width,height:ink.height)
        exactTypography.inspect(line, role: face, text: value, inkBox: inkBox)
        context.textPosition = CGPoint(x:left, y:baseline)
        CTLineDraw(line, context)
    }

    func contour(_ dark: Bool) {
        let edge = dark ? rgb(78, 124, 98) : rgb(237, 218, 179)
        context.setStrokeColor(edge)
        context.setLineWidth(dark ? 0.9 : 1.5)
        for (x, y, flip) in [(CGFloat(0), CGFloat(93), CGFloat(1)),
                             (CGFloat(1080), height-83, CGFloat(-1))] {
            for idx in 0..<9 {
                let w=CGFloat(idx)*26+28
                let p=CGMutablePath()
                p.move(to: CGPoint(x: x-flip*35, y: height-y+w))
                p.addCurve(to: CGPoint(x: x-flip*35, y: height-y-w),
                           control1: CGPoint(x:x+flip*w, y:height-y+w*0.68),
                           control2: CGPoint(x:x+flip*w, y:height-y-w*0.68))
                context.addPath(p)
                context.strokePath()
            }
        }
    }

    func photo(_ image: CGImage, top: CGFloat, inset: CGFloat, photoHeight: CGFloat,
               radius: CGFloat, border: CGColor) {
        let frame = rect(inset, top, width-2*inset, photoHeight)
        let path = CGPath(roundedRect: frame, cornerWidth: radius, cornerHeight: radius, transform: nil)
        context.saveGState()
        context.addPath(path)
        context.clip()
        let scale = max(frame.width/CGFloat(image.width), frame.height/CGFloat(image.height))
        let w = CGFloat(image.width)*scale
        let h = CGFloat(image.height)*scale
        context.draw(image, in: CGRect(x: frame.midX-w/2, y: frame.midY-h/2, width:w, height:h))
        context.restoreGState()
        context.setLineWidth(3)
        context.setStrokeColor(border)
        context.addPath(path)
        context.strokePath()
    }

    func draw(image: CGImage, logo: CGImage, lines: [String]) {
        let dark = topic == "17"
        let background = dark ? rgb(13, 62, 48) : (topic == "13" ? rgb(248, 232, 196) : cream)
        filled(rect(0, 0, width, height), background)
        contour(dark)
        let logoTop: CGFloat = story ? 267 : 58
        let logoW: CGFloat = 362
        let logoH = CGFloat(logo.height)/CGFloat(logo.width)*logoW
        if dark {
            filled(rect(306,logoTop-16,468,logoH+33),cream,radius:26)
        }
        context.draw(logo, in: rect((width-logoW)/2,logoTop,logoW,logoH))
        let accent = dark ? rgb(254, 211, 102) : gold

        if topic == "13" {
            let artTop: CGFloat = story ? 409 : 167
            photo(image, top: artTop, inset: 43, photoHeight: 683, radius: 26, border: ochre)
            let textTop: CGFloat = story ? 1160 : 885
            centeredText(lines[0], top:textTop,size:82,color:ink)
            centeredText(lines[1], top:textTop+112,size:82,color:accent)
        } else {
            let top: CGFloat = story ? 399 : 181
            let lineSize: CGFloat = topic == "17" ? 78 : 84
            centeredText(lines[0],top:top,size:lineSize,color:dark ? cream : ink)
            centeredText(lines[1],top:top+113,size:lineSize,color:accent)
            let artTop: CGFloat = story ? 652 : 415
            if topic == "21" {
                filled(rect(0,artTop-18,width,story ? 1000 : 953),ink)
            }
            let artHeight: CGFloat = topic == "17" ? 650 : 738
            photo(image,top:artTop,inset:topic == "17" ? 72 : 55,photoHeight:artHeight,
                  radius:topic == "17" ? 18 : 39,border:ochre)
        }
        let footerTop: CGFloat = story ? 1482 : 1213
        switch topic {
        case "13":
            filled(rect(500,footerTop+1,80,5),ochre,radius:2)
            centeredText("neptrails.com",top:footerTop+23,size:39,color:ink,face:"Cabin")
        case "17":
            centeredText("neptrails.com",top:footerTop+13,size:45,color:cream,face:"Cabin")
        case "21":
            filled(rect(295,footerTop,490,81),cream,radius:41)
            centeredText("neptrails.com",top:footerTop+10,size:43,color:ink,face:"Cabin")
        default:
            filled(rect(312,footerTop,456,80),ink,radius:40)
            centeredText("neptrails.com",top:footerTop+10,size:42,color:cream,face:"Cabin")
        }
    }
}

func openImage(_ name: String) -> CGImage {
    let asset = CGImageSourceCreateWithURL(URL(fileURLWithPath:name) as CFURL, nil)!
    return CGImageSourceCreateImageAtIndex(asset,0,nil)!
}
func save(_ image: CGImage, _ path: String, _ type: UTType) {
    let destination=CGImageDestinationCreateWithURL(URL(fileURLWithPath:path) as CFURL,type.identifier as CFString,1,nil)!
    CGImageDestinationAddImage(destination,image,[kCGImageDestinationLossyCompressionQuality:0.94] as CFDictionary)
    precondition(CGImageDestinationFinalize(destination),"Could not save output")
}

let a = CommandLine.arguments
guard a.count == 9 else { fatalError("scene logo topic format prefix headline1 headline2") }
let design = Design(topic:a[3],format:a[4])
design.draw(image:openImage(a[1]),logo:openImage(a[2]),lines:[a[6],a[7]])
let output = design.context.makeImage()!
save(output,a[5]+".png",.png)
save(output,a[5]+".jpg",.jpeg)
