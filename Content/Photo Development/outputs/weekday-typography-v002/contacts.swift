import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

let a=CommandLine.arguments
guard a.count >= 5, (a.count-2)%3 == 0 else { fatalError("output path then topic label / feed path / story path triplets") }
let count=(a.count-2)/3
let width=1120
let height=36+(count+1)/2*408
let color=CGColorSpace(name:CGColorSpace.sRGB)!
let context=CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:0,space:color,bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
context.setFillColor(CGColor(red:0.96,green:0.95,blue:0.91,alpha:1))
context.fill(CGRect(x:0,y:0,width:width,height:height))
context.interpolationQuality = .high
func draw(_ file:String,x:Int,top:Int,w:Int,h:Int) {
    let ref=CGImageSourceCreateWithURL(URL(fileURLWithPath:file) as CFURL,nil)!
    let art=CGImageSourceCreateImageAtIndex(ref,0,nil)!
    context.draw(art,in:CGRect(x:x,y:height-top-h,width:w,height:h))
}
func label(_ text:String,x:Int,top:Int) {
    let font=CTFontCreateWithName("HelveticaNeue-Medium" as CFString,20,nil)
    let styled=NSAttributedString(string:text,attributes:[
        NSAttributedString.Key(kCTFontAttributeName as String):font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String):CGColor(red:0.06,green:0.24,blue:0.17,alpha:1),
    ])
    context.textMatrix = .identity
    context.textPosition=CGPoint(x:x,y:height-top-20)
    CTLineDraw(CTLineCreateWithAttributedString(styled),context)
}
for i in 0..<count {
    let x=38+(i%2)*544
    let y=25+(i/2)*408
    label(a[2+i*3]+" · Feed and Story",x:x,top:y)
    draw(a[3+i*3],x:x,top:y+32,w:288,h:360)
    draw(a[4+i*3],x:x+310,top:y+32,w:202,h:360)
}
let output=CGImageDestinationCreateWithURL(URL(fileURLWithPath:a[1]) as CFURL,UTType.jpeg.identifier as CFString,1,nil)!
CGImageDestinationAddImage(output,context.makeImage()!,[kCGImageDestinationLossyCompressionQuality:0.94] as CFDictionary)
precondition(CGImageDestinationFinalize(output))
