import XCTest

/// Plays the real app in the simulator. Screenshots go to SHOTS_DIR (CI uploads them).
final class GameUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .landscapeLeft
    }

    private func control(_ text: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    /// The first page load after a cold boot can take a cloud Mac over a minute.
    private func see(_ text: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(control(text).waitForExistence(timeout: 120), "no \"\(text)\" on screen", file: file, line: line)
    }

    private func tap(_ text: String, file: StaticString = #filePath, line: UInt = #line) {
        see(text, file: file, line: line)
        control(text).tap()
    }

    private func shot(_ name: String) throws {
        Thread.sleep(forTimeInterval: 1.5)
        guard let folder = ProcessInfo.processInfo.environment["SHOTS_DIR"] else { return }
        try XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
    }

    func testShiftIsPlayedAndSettingsKept() throws {
        app.launch()
        see("Solo survivor")
        try shot("1-title")
        tap("SETTINGS")
        let layout = control("Left-handed layout")
        XCTAssertTrue(layout.waitForExistence(timeout: 10))
        try shot("2-settings")
        layout.tap()
        try shot("3-left-handed")
        tap("BACK")
        tap("Solo survivor")
        tap("Freight Yard")
        see("Pause")
        try shot("4-wave")

        // Leaving the app pauses the shift.
        XCUIDevice.shared.press(.home)
        app.activate()
        see("Resume")
        try shot("5-paused")

        app.terminate()
        app.launch()
        tap("SETTINGS")
        see("Left-handed layout")
        try shot("6-settings-kept")
    }
}
