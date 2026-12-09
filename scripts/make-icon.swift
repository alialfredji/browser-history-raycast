// Renders assets/icon.png (512x512): dark tile, history clock with a back arrow, magnifier.
// Run: swift scripts/make-icon.swift assets/icon.png
import AppKit

let size = 512.0
let img = NSImage(size: NSSize(width: size, height: size))
img.lockFocus()
let ctx = NSGraphicsContext.current!.cgContext

let tile = CGRect(x: 16, y: 16, width: size - 32, height: size - 32)
ctx.addPath(CGPath(roundedRect: tile, cornerWidth: 110, cornerHeight: 110, transform: nil))
ctx.clip()
let colors = [NSColor(srgbRed: 0.16, green: 0.36, blue: 0.95, alpha: 1).cgColor,
              NSColor(srgbRed: 0.07, green: 0.12, blue: 0.42, alpha: 1).cgColor] as CFArray
let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1])!
ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: size), end: CGPoint(x: size, y: 0), options: [])
ctx.resetClip()

// Clock ring with a gap at the top left, where the back arrow sits.
let c = CGPoint(x: 236, y: 276)
let r = 132.0
ctx.setStrokeColor(NSColor.white.cgColor)
ctx.setLineWidth(30)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
let ring = CGMutablePath()
ring.addArc(center: c, radius: r, startAngle: .pi * 0.85, endAngle: -.pi * 0.95, clockwise: true)
ctx.addPath(ring)
ctx.strokePath()
// Arrow head at the ring's start
let a0 = CGPoint(x: c.x + r * cos(.pi * 0.85), y: c.y + r * sin(.pi * 0.85))
let head = CGMutablePath()
head.move(to: CGPoint(x: a0.x - 52, y: a0.y - 4))
head.addLine(to: a0)
head.addLine(to: CGPoint(x: a0.x + 6, y: a0.y + 52))
ctx.addPath(head)
ctx.strokePath()
// Hands
let hands = CGMutablePath()
hands.move(to: CGPoint(x: c.x, y: c.y + 76))
hands.addLine(to: c)
hands.addLine(to: CGPoint(x: c.x + 56, y: c.y - 40))
ctx.setLineWidth(26)
ctx.addPath(hands)
ctx.strokePath()

// Magnifier, bottom right
let m = CGPoint(x: 360, y: 150)
ctx.setFillColor(NSColor(srgbRed: 1.0, green: 0.55, blue: 0.20, alpha: 1).cgColor)
ctx.fillEllipse(in: CGRect(x: m.x - 62, y: m.y - 62, width: 124, height: 124))
ctx.setStrokeColor(NSColor.white.cgColor)
ctx.setLineWidth(18)
ctx.strokeEllipse(in: CGRect(x: m.x - 34, y: m.y - 28, width: 54, height: 54))
let handle = CGMutablePath()
handle.move(to: CGPoint(x: m.x + 13, y: m.y - 21))
handle.addLine(to: CGPoint(x: m.x + 34, y: m.y - 42))
ctx.addPath(handle)
ctx.strokePath()

img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
let png = rep.representation(using: .png, properties: [:])!
let out = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "assets/icon.png")
try! png.write(to: out)
print("wrote \(out.path)")
