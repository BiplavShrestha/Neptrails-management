// Actual articulated character animation, rendered locally with free tools.
import Foundation
import AppKit
import CoreText
import ImageIO
import UniformTypeIdentifiers

struct Part: Decodable {
    let name: String; let path: String; let pivot: [Double]
    let rest_degrees: Double; let length_scale: Double
}
struct Rig: Decodable {
    let name: String; let width: Int; let height: Int; let body: String
    let anchor: [Double]; let nominal_height: Double; let parts: [Part]
}
struct RigFile: Decodable { let rigs: [Rig] }
enum Failure: Error { case message(String) }
func require(_ condition: Bool, _ message: String) throws {
    if !condition { throw Failure.message(message) }
}
func ease(_ n: Double) -> Double { let x = min(1,max(0,n)); return x*x*(3-2*x) }
func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(red: CGFloat((hex >> 16) & 255)/255, green: CGFloat((hex >> 8) & 255)/255,
            blue: CGFloat(hex & 255)/255, alpha: alpha)
}
func image(_ path: String) throws -> CGImage {
    guard let s = CGImageSourceCreateWithURL(URL(fileURLWithPath:path) as CFURL,nil),
          let im = CGImageSourceCreateImageAtIndex(s,0,nil) else { throw Failure.message("Missing image: \(path)") }
    return im
}
func png(_ im: CGImage, _ path: URL) throws {
    guard let dst = CGImageDestinationCreateWithURL(path as CFURL,UTType.png.identifier as CFString,1,nil) else {
        throw Failure.message("Could not save preview")
    }
    CGImageDestinationAddImage(dst,im,nil)
    try require(CGImageDestinationFinalize(dst),"PNG write failed")
}

final class Puppet {
    let rig: Rig; let body: CGImage; let pieces: [String:CGImage]
    init(_ rig: Rig) throws {
        self.rig = rig; body = try image(rig.body)
        var loaded: [String:CGImage] = [:]
        for part in rig.parts { loaded[part.name] = try image(part.path) }
        pieces = loaded
    }
    func draw(_ ctx: CGContext, x: Double, footY: Double, height: Double, time: Double, phase: Double, walking: Double) {
        let gait = time * 2 * Double.pi / 1.15 + phase
        let scale = height / rig.nominal_height
        let bounce = walking * (4 + 7 * (1-cos(gait*2))/2)
        ctx.saveGState()
        ctx.translateBy(x:x,y:footY+bounce)
        ctx.scaleBy(x:scale,y:scale)
        ctx.rotate(by:walking * 0.012 * sin(gait))
        let box = CGRect(x:-rig.anchor[0],y:rig.anchor[1]-Double(rig.height),width:Double(rig.width),height:Double(rig.height))

        func limb(_ name: String) {
            guard let p = rig.parts.first(where:{$0.name==name}), let im = pieces[name] else { return }
            let leg = name.contains("leg")
            let side = name == "left_leg" ? 1.0 : -1.0
            let waveWindow = ease((time-5.2)/0.6) * (1-ease((time-9.0)/0.7))
            let swing = leg ? side * sin(gait) * 0.205 * walking :
                (0.035 * sin(gait) * walking + waveWindow * (rig.name == "nepti" ? 0.22 : 0.085) * sin((time-5.2)*7.5))
            let px = p.pivot[0]-rig.anchor[0]
            let py = rig.anchor[1]-p.pivot[1]
            ctx.saveGState()
            // Slight alternating lift accompanies the rotation of each leg.
            if leg { ctx.translateBy(x:0,y:max(0,side*sin(gait))*8*walking) }
            ctx.translateBy(x:px,y:py)
            ctx.rotate(by:swing-p.rest_degrees*Double.pi/180)
            ctx.scaleBy(x:1,y:p.length_scale)
            ctx.translateBy(x:-px,y:-py)
            ctx.draw(im,in:box)
            ctx.restoreGState()
        }
        limb("right_leg"); limb("left_leg"); limb("arm")
        ctx.draw(body,in:box)
        ctx.restoreGState()
    }
}

final class Scene {
    let w: CGFloat = 1080; let h: CGFloat = 1920
    let puppets: [Puppet]
    let sky: CGGradient
    init(_ rigs: [Rig]) throws {
        puppets = try rigs.map(Puppet.init)
        sky = CGGradient(colorsSpace:CGColorSpaceCreateDeviceRGB(),
                         colors:[color(0x8CCAD7),color(0xD9EAD9),color(0xFFF0CC)] as CFArray,
                         locations:[0,0.65,1])!
    }
    func polygon(_ ctx: CGContext, _ points: [(CGFloat,CGFloat)], _ fill: CGColor) {
        guard let first = points.first else { return }
        ctx.beginPath(); ctx.move(to:CGPoint(x:first.0,y:first.1))
        for p in points.dropFirst() { ctx.addLine(to:CGPoint(x:p.0,y:p.1)) }
        ctx.closePath(); ctx.setFillColor(fill); ctx.fillPath()
    }
    func ellipse(_ ctx: CGContext, _ rect: CGRect, _ fill: CGColor) {
        ctx.setFillColor(fill);ctx.fillEllipse(in:rect)
    }
    func cloud(_ ctx: CGContext, x: CGFloat, y: CGFloat, scale: CGFloat) {
        ctx.saveGState();ctx.translateBy(x:x,y:y);ctx.scaleBy(x:scale,y:scale)
        for (px,py,pw,ph) in [(0.0,0.0,190.0,40.0),(35.0,10.0,85.0,50.0),(95.0,5.0,80.0,65.0)] {
            ellipse(ctx,CGRect(x:px,y:py,width:pw,height:ph),color(0xFFF8E4,0.55))
        }
        ctx.restoreGState()
    }
    func pine(_ ctx: CGContext, x: CGFloat, y: CGFloat, scale: CGFloat, dark: Bool) {
        ctx.saveGState();ctx.translateBy(x:x,y:y);ctx.scaleBy(x:scale,y:scale)
        ctx.setFillColor(color(dark ? 0x536044 : 0x7C8B65));ctx.fill(CGRect(x:-5,y:-10,width:10,height:150))
        for j in 0..<4 {
            let yy = CGFloat(j)*39;let half = CGFloat(60-j*11)
            polygon(ctx,[(-half,yy),(0,yy+94),(half,yy)],color(dark ? 0x214D3D : 0x70927A))
            polygon(ctx,[(0,yy),(0,yy+94),(half,yy)],color(dark ? 0x315F45 : 0x86A082))
        }
        ctx.restoreGState()
    }
    func label(_ ctx: CGContext, _ value: String, y: CGFloat, size: CGFloat, alpha: CGFloat = 1, latin: Bool = false, ink: UInt32 = 0x173D32) {
        let font = latin ? NSFont.systemFont(ofSize:size,weight:.semibold) :
            (NSFont(name:"Devanagari Sangam MN",size:size) ?? NSFont.systemFont(ofSize:size))
        let attributes: [NSAttributedString.Key:Any] = [.font:font,.foregroundColor:NSColor(cgColor:color(ink,alpha))!, .kern:latin ? 1.4 : 0]
        let line = CTLineCreateWithAttributedString(NSAttributedString(string:value,attributes:attributes))
        let box = CTLineGetBoundsWithOptions(line,[.useGlyphPathBounds])
        ctx.textMatrix = .identity;ctx.textPosition = CGPoint(x:(w-box.width)/2-box.minX,y:y)
        CTLineDraw(line,ctx)
    }
    func background(_ ctx: CGContext, _ t: Double) {
        ctx.drawLinearGradient(sky,start:CGPoint(x:0,y:h),end:CGPoint(x:0,y:750),options:[.drawsAfterEndLocation])
        ellipse(ctx,CGRect(x:811,y:1554,width:124,height:124),color(0xFFF4CA,0.85))
        ellipse(ctx,CGRect(x:789,y:1532,width:168,height:168),color(0xFFF4CA,0.16))
        cloud(ctx,x:100+CGFloat(t*2.3),y:1500,scale:1.55)
        cloud(ctx,x:600+CGFloat(t*1.4),y:1430,scale:1.1)
        cloud(ctx,x:-70+CGFloat(t*2.7),y:1320,scale:1)
        // An invented landscape: no claim about a named trail or mountain.
        ctx.saveGState();ctx.translateBy(x:-CGFloat(t)*1.4,y:0)
        polygon(ctx,[(-80,1050),(72,1290),(178,1175),(330,1460),(454,1265),(584,1370),(720,1220),(877,1495),(1050,1250),(1170,1370),(1190,950)],color(0x93B4B4))
        polygon(ctx,[(188,1185),(330,1460),(453,1265),(392,1304),(348,1350),(326,1316),(301,1374),(273,1305)],color(0xF1F1E3))
        polygon(ctx,[(739,1250),(877,1495),(1050,1250),(950,1310),(905,1390),(877,1365),(853,1400),(815,1320)],color(0xF5F0DD))
        polygon(ctx,[(330,1460),(326,1316),(348,1350),(392,1304),(453,1265)],color(0xCEDBD5))
        polygon(ctx,[(877,1495),(877,1365),(905,1390),(950,1310),(1050,1250)],color(0xCBDAD5))
        polygon(ctx,[(-80,930),(90,1180),(238,1080),(395,1255),(558,1055),(733,1188),(900,1045),(1100,1240),(1190,820)],color(0x6D9589))
        polygon(ctx,[(-100,820),(110,1020),(295,969),(450,1110),(624,948),(815,1040),(1100,930),(1190,650)],color(0x527F68))
        ctx.restoreGState()
        // Distant trees move more slowly than the foreground as the camera follows.
        for i in -2..<18 {
            let x = CGFloat(i)*94-CGFloat(t*7).truncatingRemainder(dividingBy:94)
            let y: CGFloat = 835 + sin(CGFloat(i)*1.7)*35
            pine(ctx,x:x,y:y,scale:0.6+CGFloat((i+20)%3)*0.13,dark:false)
        }
        let land = CGGradient(colorsSpace:CGColorSpaceCreateDeviceRGB(),colors:[color(0x789456),color(0x446949)] as CFArray,locations:[0,1])!
        ctx.saveGState()
        let hill = CGMutablePath();hill.move(to:CGPoint(x:0,y:810))
        hill.addCurve(to:CGPoint(x:1080,y:850),control1:CGPoint(x:330,y:1015),control2:CGPoint(x:730,y:870))
        hill.addLine(to:CGPoint(x:1080,y:0));hill.addLine(to:.zero);hill.closeSubpath();ctx.addPath(hill);ctx.clip()
        ctx.drawLinearGradient(land,start:CGPoint(x:0,y:950),end:.zero,options:[.drawsBeforeStartLocation,.drawsAfterEndLocation]);ctx.restoreGState()
        let trail = CGMutablePath();trail.move(to:CGPoint(x:775,y:900))
        trail.addCurve(to:CGPoint(x:485,y:700),control1:CGPoint(x:640,y:850),control2:CGPoint(x:520,y:823))
        trail.addCurve(to:CGPoint(x:-110,y:0),control1:CGPoint(x:270,y:560),control2:CGPoint(x:260,y:220))
        trail.addLine(to:CGPoint(x:1135,y:0))
        trail.addCurve(to:CGPoint(x:650,y:700),control1:CGPoint(x:1040,y:400),control2:CGPoint(x:565,y:550))
        trail.addCurve(to:CGPoint(x:805,y:900),control1:CGPoint(x:650,y:790),control2:CGPoint(x:715,y:850));trail.closeSubpath()
        ctx.addPath(trail);ctx.setFillColor(color(0xD2B78A));ctx.fillPath()
        // Moving ground marks make travel visible independently of character bobbing.
        for i in 0..<29 {
            let x = (CGFloat(i*179)+140-CGFloat(t*36)).truncatingRemainder(dividingBy:1000)
            let xx = x < 0 ? x+1000 : x
            let y = CGFloat((i*137)%590)+40
            if xx > 145 && xx < 955 && y < 470 {
                ellipse(ctx,CGRect(x:xx,y:y,width:14+CGFloat(i%4)*5,height:4+CGFloat(i%3)*2),color(0x9A8C6E,0.38))
            }
        }
        for i in 0..<4 {
            pine(ctx,x:CGFloat(i)*200-125-CGFloat(t*12),y:715+CGFloat(i%2)*50,scale:1.25,dark:true)
            pine(ctx,x:1050+CGFloat(i)*200-CGFloat(t*12),y:745+CGFloat(i%2)*35,scale:1.5,dark:true)
        }
    }
    func draw(_ ctx: CGContext, at t: Double) {
        ctx.interpolationQuality = .high
        background(ctx,t)
        let pause = ease((t-5.0)/0.6) * (1-ease((t-9.2)/0.8))
        let walking = (1-pause) * (1-ease((t-12.8)/0.8))
        let approach = ease(t/5.0)
        let resume = ease((t-9.6)/3.8)
        let x1 = 385+approach*20+resume*25
        let x2 = 792+resume*8
        let y1 = 345-approach*24-resume*10
        let y2 = 470-approach*20-resume*10
        let size1 = 650+approach*30+resume*15
        let size2 = 690+approach*20+resume*10
        for (x,y,wide) in [(x1,y1,285.0),(x2,y2,250.0)] {
            ellipse(ctx,CGRect(x:x-wide/2,y:y-17,width:wide,height:40),color(0x3B4A33,0.17))
            ellipse(ctx,CGRect(x:x-wide*0.35,y:y-11,width:wide*0.70,height:25),color(0x3B4A33,0.15))
        }
        puppets[1].draw(ctx,x:x2,footY:y2,height:size2,time:t,phase:1.0,walking:walking)
        puppets[0].draw(ctx,x:x1,footY:y1,height:size1,time:t,phase:0,walking:walking)
        // Fine foreground leaves and flowers frame the scene without covering faces.
        for i in 0..<14 {
            let left = i < 7
            let x = left ? CGFloat(i*28)-25 : 930+CGFloat((i-7)*27)
            let y = CGFloat((i*31)%130)
            ctx.setStrokeColor(color(0x284E38));ctx.setLineWidth(4)
            ctx.move(to:CGPoint(x:x,y:y));ctx.addQuadCurve(to:CGPoint(x:x+8*sin(t*1.8+Double(i)),y:y+60),control:CGPoint(x:x+10,y:y+30));ctx.strokePath()
            ellipse(ctx,CGRect(x:x-8,y:y+48,width:20,height:20),color(i%2 == 0 ? 0xEDB44D : 0xD6747C))
        }
        label(ctx,"neptrails",y:1772,size:46,alpha:0.9,latin:true)
        let intro = 1-ease((t-4.0)/0.65)
        if intro > 0.001 {
            label(ctx,"साथ लागौँ,",y:1655,size:74,alpha:intro)
            label(ctx,"यात्रा गरौँ।",y:1570,size:74,alpha:intro)
        }
        let waveText = ease((t-5.4)/0.5)*(1-ease((t-9.2)/0.5))
        if waveText > 0.001 { label(ctx,"नेप्टे र नेप्टीसँग",y:1635,size:66,alpha:waveText) }
        let end = ease((t-11.5)/0.8)
        if end > 0.001 {
            label(ctx,"हरेक पाइलामा",y:1655,size:69,alpha:end)
            label(ctx,"नयाँ कथा।",y:1570,size:69,alpha:end)
        }
        label(ctx,"स्थानीय बाटो, आत्मीय साथ।",y:174,size:40,alpha:0.92,ink:0x203D2D)
        let fade = min(ease(t/0.3),ease((15-t)/0.45))
        ctx.setFillColor(color(0xE4EBD5,CGFloat(1-fade)));ctx.fill(CGRect(x:0,y:0,width:w,height:h))
    }
}

@main struct Animate {
    static func main() throws {
        let args = CommandLine.arguments
        try require(args.count >= 5,"Usage: animate RIGS.json MUSIC.wav OUTPUT_DIR FFMPEG [--previews]")
        let rigs = try JSONDecoder().decode(RigFile.self,from:Data(contentsOf:URL(fileURLWithPath:args[1])))
        try require(rigs.rigs.map(\.name) == ["nepte","nepti"],"Expected Nepte and Nepti in order")
        let scene = try Scene(rigs.rigs)
        let out = URL(fileURLWithPath:args[3],isDirectory:true)
        try FileManager.default.createDirectory(at:out,withIntermediateDirectories:true)
        let width = 1080;let height = 1920;let bytes = width*height*4
        let pixels = UnsafeMutableRawPointer.allocate(byteCount:bytes,alignment:64)
        defer { pixels.deallocate() }
        func context() throws -> CGContext {
            let info = CGBitmapInfo.byteOrder32Little.rawValue|CGImageAlphaInfo.premultipliedFirst.rawValue
            guard let ctx = CGContext(data:pixels,width:width,height:height,bitsPerComponent:8,bytesPerRow:width*4,
                                      space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:info) else { throw Failure.message("No graphics context") }
            return ctx
        }
        if args.contains("--previews") {
            for (i,t) in [1.0,1.30,1.6,6.2,6.45,13.8].enumerated() {
                let ctx = try context();scene.draw(ctx,at:t)
                try png(ctx.makeImage()!,out.appendingPathComponent("pose-\(i+1).png"))
            }
            print("Saved six pose previews");return
        }
        let final = out.appendingPathComponent("neptrails-character-travel-15s.mp4")
        try require(!FileManager.default.fileExists(atPath:final.path),"Output exists; choose a fresh version")
        let encoder = Process();encoder.executableURL = URL(fileURLWithPath:args[4])
        encoder.arguments = ["-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","bgra","-s","1080x1920","-framerate","30","-i","pipe:0","-i",args[2],"-map","0:v:0","-map","1:a:0","-c:v","libx264","-preset","fast","-crf","19","-threads","4","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-t","15","-movflags","+faststart",final.path]
        let pipe = Pipe();encoder.standardInput = pipe;encoder.standardOutput = FileHandle.nullDevice
        let logPath = out.appendingPathComponent("encode.log")
        FileManager.default.createFile(atPath:logPath.path,contents:nil)
        let log = try FileHandle(forWritingTo:logPath);defer {try? log.close()};encoder.standardError = log
        try encoder.run()
        do {
            for frame in 0..<450 {
                try autoreleasepool {
                    let ctx = try context();scene.draw(ctx,at:Double(frame)/30);ctx.flush()
                    try pipe.fileHandleForWriting.write(contentsOf:Data(bytesNoCopy:pixels,count:bytes,deallocator:.none))
                }
                if frame%90 == 0 { print("Animated \(frame)/450 frames");fflush(stdout) }
            }
            try pipe.fileHandleForWriting.close();encoder.waitUntilExit()
        } catch { try? pipe.fileHandleForWriting.close();if encoder.isRunning {encoder.terminate()};throw error }
        try require(encoder.terminationStatus == 0,"FFmpeg failed; inspect encode.log")
        print("Exported "+final.path)
    }
}
