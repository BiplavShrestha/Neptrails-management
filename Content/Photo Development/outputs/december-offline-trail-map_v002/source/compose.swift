import AppKit
import CoreGraphics
import CoreText
import ImageIO
import UniformTypeIdentifiers

func loadImage(_ path: String) -> CGImage {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        fatalError("Cannot read image at \(path)")
    }
    return image
}

func saveImage(_ image: CGImage, _ path: String, _ format: UTType) {
    guard let out = CGImageDestinationCreateWithURL(
        URL(fileURLWithPath: path) as CFURL, format.identifier as CFString, 1, nil
    ) else { fatalError("Cannot create \(path)") }
    CGImageDestinationAddImage(out, image, [kCGImageDestinationLossyCompressionQuality: 0.96] as CFDictionary)
    guard CGImageDestinationFinalize(out) else { fatalError("Cannot save \(path)") }
}

func loadFont(_ path: String, _ name: String, _ size: CGFloat, weight: CGFloat? = nil) -> CTFont {
    let url = URL(fileURLWithPath: path)
    let registered = CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
    guard registered || CTFontCopyPostScriptName(CTFontCreateWithName(name as CFString, size, nil)) as String == name,
          let provider = CGDataProvider(url: url as CFURL),
          let cg = CGFont(provider) else { fatalError("Cannot register \(name)") }
    let font = CTFontCreateWithGraphicsFont(cg, size, nil, nil)
    precondition(CTFontCopyPostScriptName(font) as String == name)
    guard let weight else { return font }
    let descriptor = CTFontDescriptorCreateCopyWithVariation(
        CTFontCopyFontDescriptor(font), 0x77676874 as NSNumber, weight
    )
    return CTFontCreateWithFontDescriptor(descriptor, size, nil)
}

let args = CommandLine.arguments
precondition(args.count == 7, "compose source.png brand.png Poppins-Bold.ttf Poppins-SemiBold.ttf Cabin.ttf output-dir")
let source = loadImage(args[1])
precondition(source.width == 1122 && source.height == 1402)
let crop = CGRect(x: 0, y: 443, width: 1122, height: 764)
guard let hero = source.cropping(to: crop) else { fatalError("Cannot extract the existing illustration") }
let logo = loadImage(args[2])
let title = loadFont(args[3], "Poppins-Bold", 77)
let support = loadFont(args[4], "Poppins-SemiBold", 45)
let footer = loadFont(args[5], "Cabin-Regular", 45, weight: 660)
let output = args[6]
saveImage(hero, "\(output)/source/hero-crop.png", .png)

struct Layout {
    let height: CGFloat
    let story: Bool
    let ctx: CGContext
    let cream = CGColor(red: 0.988, green: 0.970, blue: 0.929, alpha: 1)
    let forest = CGColor(red: 0.051, green: 0.250, blue: 0.184, alpha: 1)
    let amber = CGColor(red: 0.631, green: 0.353, blue: 0.031, alpha: 1)
    let accent = CGColor(red: 0.865, green: 0.624, blue: 0.224, alpha: 1)

    init(story: Bool) {
        self.story = story
        height = story ? 1920 : 1350
        ctx = CGContext(data: nil, width: 1080, height: Int(height), bitsPerComponent: 8,
                        bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.interpolationQuality = .high
    }

    func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect {
        CGRect(x: x, y: height-y-h, width: w, height: h)
    }

    func round(_ rect: CGRect, radius: CGFloat) -> CGPath {
        CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
    }

    func text(_ copy: String, _ y: CGFloat, _ font: CTFont, _ color: CGColor, maxW: CGFloat, family: String) {
        var size = CTFontGetSize(font)
        var line = CTLineCreateWithAttributedString(NSAttributedString(string: ""))
        var ink = CGRect.zero
        repeat {
            let fitted = CTFontCreateCopyWithAttributes(font, size, nil, nil)
            let attributes: [NSAttributedString.Key: Any] = [
                NSAttributedString.Key(kCTFontAttributeName as String): fitted,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): color
            ]
            line = CTLineCreateWithAttributedString(NSAttributedString(string: copy, attributes: attributes))
            ink = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
            size -= 1
        } while ink.width > maxW && size >= 29
        let runs = CTLineGetGlyphRuns(line) as! [CTRun]
        let names = Set(runs.map {
            let attrs = CTRunGetAttributes($0) as NSDictionary
            return CTFontCopyPostScriptName(attrs[kCTFontAttributeName] as! CTFont) as String
        })
        precondition(!names.isEmpty && names.allSatisfy { $0.hasPrefix(family) }, "Unexpected font run \(names)")
        precondition(ink.width <= maxW)
        ctx.textMatrix = .identity
        ctx.textPosition = CGPoint(x: (1080-ink.width)*0.5-ink.minX, y: height-y-ink.maxY)
        CTLineDraw(line, ctx)
        print("\(story ? "Story" : "Feed") | \(names.sorted().joined(separator: "+")) | \(Int(size + 1)) px | \(copy)")
    }

    func background() {
        ctx.setFillColor(cream)
        ctx.fill(box(0, 0, 1080, height))
        ctx.setStrokeColor(CGColor(red: 0.658, green: 0.49, blue: 0.23, alpha: 0.19))
        ctx.setLineWidth(1.15)
        let corners: [(CGFloat, CGFloat, CGFloat)] = [(7, 62, 1), (1074, 92, -1), (4, height-37, 1), (1078, height-55, -1)]
        for (x, top, dir) in corners {
            let y = height-top
            for i in 0..<7 {
                let r = CGFloat(i*22+34)
                ctx.move(to: CGPoint(x: x-dir*66, y: y+r*0.78))
                ctx.addCurve(to: CGPoint(x: x+dir*r, y: y+r*0.04),
                             control1: CGPoint(x: x+dir*r*0.32, y: y+r*0.95),
                             control2: CGPoint(x: x+dir*r*0.82, y: y+r*0.62))
                ctx.addCurve(to: CGPoint(x: x-dir*78, y: y-r*0.66),
                             control1: CGPoint(x: x+dir*r*1.16, y: y-r*0.46),
                             control2: CGPoint(x: x+dir*r*0.42, y: y-r*0.87))
                ctx.strokePath()
            }
        }
    }

    func draw(hero: CGImage) -> CGImage {
        background()
        let logoW: CGFloat = 306
        let logoH = logoW * CGFloat(logo.height) / CGFloat(logo.width)
        ctx.draw(logo, in: box((1080-logoW)*0.5, story ? 242 : 66, logoW, logoH))

        ctx.addPath(round(box(501, story ? 335 : 146, 78, 5), radius: 2.4))
        ctx.setFillColor(accent)
        ctx.fillPath()
        text("इन्टरनेट नहुँदा ट्रेलको", story ? 381 : 174, title, forest, maxW: 945, family: "Poppins")
        text("नक्सा कसरी हेर्ने?", story ? 508 : 300, title, amber, maxW: 945, family: "Poppins")
        text("NepTrails को अफलाइन ट्रेल नक्सा", story ? 622 : 404, support, forest, maxW: 895, family: "Poppins")

        let imageWidth: CGFloat = 980
        let imageHeight = imageWidth * CGFloat(hero.height) / CGFloat(hero.width)
        let photo = box((1080-imageWidth)*0.5, story ? 721 : 477, imageWidth, imageHeight)
        let boundary = round(photo, radius: 31)
        ctx.saveGState()
        ctx.addPath(boundary)
        ctx.clip()
        ctx.draw(hero, in: photo)
        ctx.restoreGState()
        ctx.addPath(boundary)
        ctx.setStrokeColor(accent)
        ctx.setLineWidth(2.6)
        ctx.strokePath()

        let pillY: CGFloat = story ? 1493 : 1202
        let pillWidth: CGFloat = 422
        ctx.addPath(round(box((1080-pillWidth)*0.5, pillY, pillWidth, 80), radius: 40))
        ctx.setFillColor(forest)
        ctx.fillPath()
        text("neptrails.com", pillY+25, footer, cream, maxW: pillWidth-72, family: "Cabin")
        return ctx.makeImage()!
    }
}

for (name, story) in [("feed", false), ("story", true)] {
    let graphic = Layout(story: story).draw(hero: hero)
    saveImage(graphic, "\(output)/\(name)/render/photo.png", .png)
    saveImage(graphic, "\(output)/\(name)/render/photo.jpg", .jpeg)
}
