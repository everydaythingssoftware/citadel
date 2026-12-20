import AVFoundation
import CoreMedia
import Foundation
import ScreenCaptureKit

// Usage: sck-record <displayId> <output.mov> [fps]
// Captures the specified CGDirectDisplayID via ScreenCaptureKit with
// showsCursor = false so macOS never bakes the hardware pointer into the video.

guard CommandLine.arguments.count >= 3 else {
    fputs("Usage: sck-record <displayId> <output.mov> [fps]\n", stderr)
    exit(1)
}

guard let displayId = UInt32(CommandLine.arguments[1]) else {
    fputs("Invalid displayId: \(CommandLine.arguments[1])\n", stderr)
    exit(1)
}

let outputPath = CommandLine.arguments[2]
let fps = CommandLine.arguments.count >= 4 ? (Int(CommandLine.arguments[3]) ?? 60) : 60
let outputURL = URL(fileURLWithPath: outputPath)
try? FileManager.default.removeItem(at: outputURL)

final class DisplayWriter: NSObject, SCStreamOutput, SCStreamDelegate {
    private let writer: AVAssetWriter
    private let input: AVAssetWriterInput
    private let queue = DispatchQueue(label: "sck-record.writer")
    private var started = false
    private var finished = false
    private let stopSem = DispatchSemaphore(value: 0)

    init(width: Int, height: Int, url: URL) throws {
        writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        let settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 12_000_000,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            ],
        ]
        input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else {
            throw NSError(domain: "sck-record", code: 1, userInfo: [NSLocalizedDescriptionKey: "Cannot add video input"])
        }
        writer.add(input)
        super.init()
    }

    func start() -> Bool {
        writer.startWriting()
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of outputType: SCStreamOutputType) {
        guard outputType == .screen else { return }
        guard sampleBuffer.isValid else { return }
        if let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
           let statusRaw = attachments.first?[.status] as? Int,
           let status = SCFrameStatus(rawValue: statusRaw),
           status != .complete {
            return
        }
        queue.async { [weak self] in
            guard let self, !self.finished else { return }
            let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            if !self.started {
                self.writer.startSession(atSourceTime: pts)
                self.started = true
            }
            if self.input.isReadyForMoreMediaData {
                self.input.append(sampleBuffer)
            }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        fputs("[sck-record] stream stopped: \(error.localizedDescription)\n", stderr)
        finish()
    }

    func finish() {
        queue.sync {
            guard !finished else { return }
            finished = true
            if started {
                input.markAsFinished()
                let group = DispatchGroup()
                group.enter()
                writer.finishWriting {
                    group.leave()
                }
                group.wait()
            } else {
                writer.cancelWriting()
            }
            stopSem.signal()
        }
    }

    func waitFinished() {
        stopSem.wait()
    }
}

var streamRef: SCStream?
var writerRef: DisplayWriter?
var shuttingDown = false

let signalQueue = DispatchQueue(label: "sck-record.signals")
let handleSignal: () -> Void = {
    if shuttingDown { return }
    shuttingDown = true
    let sem = DispatchSemaphore(value: 0)
    if let stream = streamRef {
        stream.stopCapture { _ in sem.signal() }
        _ = sem.wait(timeout: .now() + 2.0)
    }
    writerRef?.finish()
    exit(0)
}

signal(SIGINT, SIG_IGN)
signal(SIGTERM, SIG_IGN)
let sigInt = DispatchSource.makeSignalSource(signal: SIGINT, queue: signalQueue)
sigInt.setEventHandler(handler: handleSignal)
sigInt.resume()
let sigTerm = DispatchSource.makeSignalSource(signal: SIGTERM, queue: signalQueue)
sigTerm.setEventHandler(handler: handleSignal)
sigTerm.resume()

let startSem = DispatchSemaphore(value: 0)
Task {
    do {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        guard let display = content.displays.first(where: { $0.displayID == displayId }) else {
            fputs("[sck-record] display \(displayId) not found\n", stderr)
            exit(2)
        }
        let width = Int(display.width)
        let height = Int(display.height)
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let config = SCStreamConfiguration()
        config.width = width
        config.height = height
        config.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(fps))
        config.showsCursor = false
        config.pixelFormat = kCVPixelFormatType_32BGRA
        config.queueDepth = 6

        let writer = try DisplayWriter(width: width, height: height, url: outputURL)
        guard writer.start() else {
            fputs("[sck-record] writer failed to start\n", stderr)
            exit(3)
        }
        writerRef = writer

        let stream = SCStream(filter: filter, configuration: config, delegate: writer)
        try stream.addStreamOutput(writer, type: .screen, sampleHandlerQueue: nil)
        streamRef = stream
        try await stream.startCapture()
        fputs("[sck-record] capturing display \(displayId) (\(width)x\(height) @ \(fps)fps, showsCursor=false)\n", stdout)
        fflush(stdout)
        startSem.signal()
    } catch {
        fputs("[sck-record] failed: \(error)\n", stderr)
        exit(4)
    }
}

startSem.wait()
dispatchMain()
