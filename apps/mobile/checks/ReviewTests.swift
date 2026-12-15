import XCTest

@available(iOS 17.0, *)
final class Review: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "fi.wishlist.mobile.dev")
  override func setUp() {
    continueAfterFailure = false
    app.activate()
    if app.buttons["Peruuta"].exists { tap("Peruuta") }
    if app.buttons["Dark"].exists || app.buttons["Tumma"].exists || app.buttons["Tili"].exists
      || app.buttons["Lisää toive"].exists
    {
      if !app.buttons["English"].exists { tap("Demo") }
      tap("English")
      tap("System")
      tap("demo-start")
    }
    if !app.buttons["Demo"].exists && app.buttons["Cancel"].exists {
      tap("Cancel")
      if app.buttons["Discard"].waitForExistence(timeout: 1) { tap("Discard") }
    }
  }
  func tap(_ title: String, file: StaticString = #filePath, line: UInt = #line) {
    let item = app.buttons[title].firstMatch
    XCTAssertTrue(item.exists || item.waitForExistence(timeout: 6), title, file: file, line: line)
    if !item.isHittable { app.swipeUp() }
    item.tap()
  }
  func demo(_ name: String) {
    tap("Demo")
    tap(name)
    XCTAssertTrue(app.buttons["English"].waitForNonExistence(timeout: 4))
  }
  func login() {
    tap("Continue as Liisa")
    tap("Verify and continue")
  }
  func audit(_ name: String) throws {
    try XCTContext.runActivity(named: name) { _ in
      try app.performAccessibilityAudit { issue in
        print(
          "Audit issue", name, issue.compactDescription, issue.element?.label ?? "unidentified",
          issue.element?.frame ?? .zero)
        return false
      }
    }
  }
  func swipeBack() {
    let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.53))
    let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.87, dy: 0.53))
    edge.press(forDuration: 0.05, thenDragTo: end)
  }

  func testSwipeBack() {
    demo("demo-start")
    tap("Account")
    XCTAssertTrue(app.buttons["Your plan"].waitForExistence(timeout: 4))
    swipeBack()
    XCTAssertTrue(app.buttons["Create list"].waitForExistence(timeout: 4))
    demo("Add from a shop")
    tap("Add wish")
    let title = app.textFields["Title"]
    title.tap()
    title.typeText("Book")
    swipeBack()
    tap("Keep editing")
    XCTAssertEqual(title.value as? String, "Book")
    swipeBack()
    tap("Discard")
    XCTAssertTrue(app.buttons["Add wish"].waitForExistence(timeout: 4))
    swipeBack()
    XCTAssertTrue(app.buttons["Create list"].waitForExistence(timeout: 4))
  }

  func testBrowseAndFavorites() throws {
    demo("demo-start")
    for section in ["Browse", "Favorites"] {
      tap(section)
      for (category, card) in [
        ("Lists", "A little garden"), ("Wishes", "Flowers for the kitchen table"),
        ("People", "Aino Lehtinen"),
      ] {
        tap(category)
        XCTAssertTrue(app.buttons[section].wait(for: \.isSelected, toEqual: true, timeout: 3))
        XCTAssertTrue(app.buttons[category].wait(for: \.isSelected, toEqual: true, timeout: 3))
        let result = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", card))
          .firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 3))
        if section == "Favorites" && category == "People" { capture("people") }
        try audit("\(section) — \(category)")
      }
    }
    tap("Browse")
    XCTAssertTrue(app.buttons["People"].wait(for: \.isSelected, toEqual: true, timeout: 3))
    tap("My lists")
  }

  func testForm() throws {
    demo("demo-start")
    let toggle = app.switches["Show lists shared with me"]
    XCTAssertTrue(toggle.waitForExistence(timeout: 4))
    XCTAssertGreaterThanOrEqual(toggle.frame.height, 44)
    toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.5)).tap()
    XCTAssertTrue(app.staticTexts["No shared lists yet."].waitForExistence(timeout: 3))
    try audit("My lists")
    demo("Add from a shop")
    try audit("Gallery")
    tap("Add wish")
    try audit("Editor")
    app.swipeUp()
    let hidden = app.switches["Hide this wish from viewers"]
    XCTAssertGreaterThanOrEqual(hidden.frame.height, 44)
    let priority = app.buttons["Priority 4 of 5"]
    priority.tap()
    XCTAssertTrue(priority.wait(for: \.isSelected, toEqual: true, timeout: 3))
    tap("Save wish")
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 4))
    XCTAssertTrue(app.staticTexts["Enter a title"].firstMatch.waitForExistence(timeout: 3))
    let label = app.staticTexts["Title"].firstMatch
    let error = app.staticTexts["Enter a title"].firstMatch
    let visible = NSPredicate { _, _ in
      label.frame.minY >= self.app.buttons["Cancel"].frame.maxY
        && error.frame.maxY <= self.app.buttons["Save wish"].frame.minY
    }
    expectation(for: visible, evaluatedWith: app)
    waitForExpectations(timeout: 4)
    app.textFields["Title"].typeText("New mug")
    tap("Save wish")
    XCTAssertTrue(app.buttons["Edit wish"].waitForExistence(timeout: 5))
    try audit("Saved wish")
  }
  func testReservation() throws {
    demo("Open a public wish")
    try audit("Wish link")
    tap("Sign in to reserve")
    login()
    tap("Reserve wish")
    try audit("Confirmation")
    tap("Confirm reservation")
    tap("View my reservations")
    try audit("Reservations")
    tap("Cancel reservation")
    tap("Release this wish")
    XCTAssertTrue(app.staticTexts["Reservation canceled."].waitForExistence(timeout: 6))
  }
  func testInvite() throws {
    demo("Invite and join")
    try audit("Invite")
    tap("Invite and keep hidden")
    tap("Switch account")
    login()
    try audit("Invitation")
    tap("Accept invitation")
    XCTAssertTrue(app.staticTexts["Invitation accepted"].waitForExistence(timeout: 6))
    XCTAssertFalse(app.staticTexts["Birthday wishes"].exists)
    capture("hidden")
    try audit("Hidden membership")
  }
  func testPremium() throws {
    demo("Free account")
    capture("free")
    try audit("Free account")
    tap("Review sample Apple plan")
    tap("Try delayed confirmation")
    tap("Check purchase status")
    tap("Manage subscription · Apple")
    try audit("Subscription")
    tap("Turn off renewal")
    XCTAssertTrue(
      app.staticTexts["Access ends on 14 Jan 2027. No renewal."].waitForExistence(timeout: 6))
    try audit("Renewal off")
  }
  func testFinnish() throws {
    tap("Demo")
    tap("Dark")
    tap("Suomi")
    tap("Lisää kaupasta")
    XCTAssertTrue(app.buttons["English"].waitForNonExistence(timeout: 4))
    XCTAssertTrue(app.buttons["Lisää toive"].waitForExistence(timeout: 4))
    capture("finnish")
    try audit("Finnish gallery")
    tap("Lisää toive")
    try audit("Finnish editor")
    tap("Peruuta")
    tap("Demo")
    tap("English")
    tap("System")
    tap("demo-start")
  }
  func capture(_ name: String) {
    // Let native transitions and the selection spring settle before capturing the frame.
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.6))
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  func card(_ name: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
  }

  func testListTools() throws {
    demo("demo-start")
    tap("Create list")
    let title = app.textFields["Title"]
    title.tap()
    title.typeText("Trip ideas")
    tap("Create list")
    tap("List settings")
    try audit("List settings")
    capture("settings")
    tap("Botanical")
    tap("Save changes")
    XCTAssertTrue(app.buttons["Add wish"].waitForExistence(timeout: 4))
    capture("list")
    tap("Share & access")
    tap("Show QR code")
    capture("card")
    tap("List access")
    try audit("Access")
    capture("access")
    let field = app.textFields["Username"]
    field.tap()
    field.typeText("Aino")
    tap("Invite")
    tap("Simulate acceptance")
    XCTAssertTrue(app.staticTexts["Aino"].firstMatch.exists)
    tap("Back")
    tap("Back")
    tap("Back")
    XCTAssertTrue(card("Trip ideas").waitForExistence(timeout: 4))
    card("A quiet Christmas").tap()
    tap("Share & access")
    XCTAssertFalse(app.buttons["Share or copy link"].exists)
    XCTAssertTrue(app.buttons["List settings"].exists)
  }

  func testProfile() throws {
    demo("demo-start")
    tap("Account")
    capture("account")
    tap("Profile and settings")
    try audit("Profile editor")
    capture("profile")
    let username = app.textFields["Username"]
    username.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 4))
    username.typeText("123")
    let edited = try XCTUnwrap(username.value as? String)
    XCTAssertTrue(edited.contains("123"))
    tap("Save profile")
    XCTAssertTrue(app.staticTexts["@" + edited].firstMatch.waitForExistence(timeout: 4))
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    capture("preferences")
    tap("English")
    tap("System")
    tap("Back")
    tap("Sign out")
    app.alerts.buttons["Sign out"].tap()
    XCTAssertTrue(app.buttons["Browse wishlists"].waitForExistence(timeout: 4))
    capture("welcome")
    tap("Try a sample account")
    login()
    tap("Account")
    XCTAssertTrue(app.staticTexts["@" + edited].firstMatch.exists)
  }
  func testFilters() throws {
    demo("demo-start")
    tap("Browse")
    capture("browse")
    tap("Wishes")
    capture("gallery")
    tap("Filters")
    try audit("Wish filters")
    capture("filters")
    tap("Price ↑")
    let owner = app.textFields["Find owner"]
    XCTAssertFalse(card("Aino Lehtinen").exists)
    owner.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 4))
    owner.typeText("aino")
    XCTAssertTrue(card("Aino Lehtinen").waitForExistence(timeout: 4))
    owner.typeText("\n")
    XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4))
    card("Aino Lehtinen").tap()
    card("Show results").tap()
    XCTAssertTrue(card("A little lemon tree").waitForExistence(timeout: 4))
    XCTAssertFalse(card("Porcelain coffee cup").exists)
    capture("filtered")
    let query = app.textFields["Search wishes"]
    query.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 4))
    query.typeText("lemon")
    XCTAssertEqual(query.value as? String, "lemon")
    query.typeText("\n")
    XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4))
    XCTAssertFalse(card("Flowers for the kitchen table").exists)
    card("A little lemon tree").tap()
    tap("Add to favorites")
    tap("Reserve wish")
    tap("Confirm reservation")
    tap("View my reservations")
    XCTAssertTrue(card("A little lemon tree").exists)
    tap("Favorites")
    tap("Wishes")
    capture("reserved")
    card("A little lemon tree").tap()
    capture("saved")
    tap("Remove from favorites")
    tap("Reservations")
    XCTAssertTrue(card("A little lemon tree").exists)
    tap("Browse")
    tap("Back")
    XCTAssertEqual(app.textFields["Search wishes"].value as? String, "lemon")
  }

  func testGroup() throws {
    demo("demo-start")
    tap("Browse")
    card("A little garden").tap()
    capture("byline")
    card("Flowers for the kitchen table").tap()
    capture("detail")
    tap("Reserve with others")
    XCTAssertFalse(app.buttons["Start group reservation"].isEnabled)
    app.switches.firstMatch.tap()
    capture("consent")
    try audit("Group confirmation")
    tap("Start group reservation")
    tap("Invite Elias Berg")
    capture("group")
    tap("Respond as Elias Berg")
    XCTAssertFalse(app.buttons["Join group"].isEnabled)
    app.switches.firstMatch.tap()
    tap("Join group")
    tap("Reservations")
    capture("reservations")
    tap("Manage group reservation")
    tap("Cancel group reservation")
    tap("Release this wish")
    XCTAssertTrue(app.staticTexts["Reservation canceled."].waitForExistence(timeout: 6))
    tap("Browse")
    XCTAssertTrue(app.buttons["Reserve wish"].exists)
  }
  func testPicksAndCopy() throws {
    demo("demo-welcome")
    app.swipeUp()
    capture("picks")
    tap("Books, Beautiful books to read or simply leaf through.")
    XCTAssertTrue(card("A book of modern art").waitForExistence(timeout: 4))
    card("A book of modern art").tap()
    XCTAssertFalse(app.buttons["Reserve wish"].exists)
    tap("Sign in to copy")
    login()
    tap("Copy wish")
    app.switches.firstMatch.tap()
    capture("copy")
    tap("Copy to selected lists (1)")
    XCTAssertTrue(app.staticTexts["Wish copied."].waitForExistence(timeout: 4))
    tap("My lists")
    card("Wishes for a day off").tap()
    card("A book of modern art").tap()
    tap("Mark as fulfilled")
    tap("Back")
    XCTAssertFalse(card("A book of modern art").exists)
    tap("Show fulfilled wishes (1)")
    XCTAssertTrue(card("A book of modern art").exists)
    app.swipeUp()
    capture("fulfilled")
    tap("Hide fulfilled wishes (1)")
    XCTAssertFalse(card("A book of modern art").exists)
  }

  func testThemePolish() throws {
    tap("Demo")
    tap("Light")
    XCTAssertTrue(app.buttons["Light"].wait(for: \.isSelected, toEqual: true, timeout: 3))
    tap("demo-start")
    XCTAssertTrue(app.buttons["English"].waitForNonExistence(timeout: 4))
    capture("light")
    let toggle = app.switches["Show lists shared with me"]
    toggle.tap()
    XCTAssertTrue(app.staticTexts["No shared lists yet."].waitForExistence(timeout: 3))
    capture("on")
    try audit("Shared lists")
    tap("Favorites")
    tap("Wishes")
    let flowers = card("Flowers for the kitchen table")
    XCTAssertTrue(flowers.waitForExistence(timeout: 4))
    XCTAssertTrue(flowers.label.contains("Priority 4 of 5"))
    capture("cards")
    flowers.tap()
    XCTAssertTrue(app.buttons["Remove from favorites"].waitForExistence(timeout: 4))
    capture("saved")
    tap("Remove from favorites")
    capture("unsaved")
    tap("Add to favorites")
    tap("Demo")
    tap("Dark")
    tap("Suomi")
    XCTAssertTrue(app.buttons["Tumma"].wait(for: \.isSelected, toEqual: true, timeout: 3))
    tap("demo-start")
    XCTAssertTrue(app.buttons["English"].waitForNonExistence(timeout: 4))
    capture("dark")
    tap("Suosikit")
    tap("Toiveet")
    capture("darkCards")
    try audit("Suosikit")
    let tulips = card("Kukkia keittiön pöydälle")
    XCTAssertTrue(tulips.label.contains("Tärkeys 4/5"))
    tulips.tap()
    XCTAssertTrue(app.buttons["Poista suosikeista"].waitForExistence(timeout: 4))
    capture("darkSaved")
    tap("Demo")
    tap("English")
    tap("System")
    tap("demo-start")
  }

  func testTabChanges() {
    demo("demo-start")
    for title in [
      "Browse", "Favorites", "Reservations", "My lists", "Reservations", "Favorites", "Browse",
      "My lists",
    ] {
      tap(title)
      XCTAssertTrue(app.buttons[title].wait(for: \.isSelected, toEqual: true, timeout: 3))
    }
  }
}
