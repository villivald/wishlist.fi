import XCTest

@available(iOS 17.0, *)
final class Sessions: XCTestCase {
  #if OWNER_REHEARSAL
  let app = XCUIApplication(bundleIdentifier: "fi.wishlist.mobile.owner.rehearsal")
  #else
  let app = XCUIApplication(bundleIdentifier: "fi.wishlist.mobile.dev")
  #endif
  let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  func wait(_ item: XCUIElement, _ timeout: TimeInterval = 12) {
    XCTAssertTrue(item.waitForExistence(timeout: timeout), item.description)
  }

  func tap(_ label: String) {
    let button = app.buttons[label].firstMatch
    wait(button)
    if !button.isHittable { app.swipeUp() }
    button.tap()
  }

  func declinePasswordSave() {
    for host in [system, app] {
      let decline = host.buttons["Not Now"].firstMatch
      if decline.waitForExistence(timeout: 1) {
        decline.tap()
        return
      }
    }
  }

  func enter(_ value: String, into field: XCUIElement) {
    // Let the simulator process each keyboard event before sending the next.
    for character in value { field.typeText(String(character)) }
  }

  func submitLogin(_ role: String) {
    let email = app.textFields["Email"]
    wait(email, 30)
    email.tap()
    wait(app.keyboards.firstMatch, 4)
    enter("\(role)@example.test", into: email)
    XCTAssertEqual(email.value as? String, "\(role)@example.test")
    let password = app.secureTextFields["Password"]
    password.tap()
    enter("Fixture-only-password!", into: password)
    tap("Sign in")
  }

  func login(_ role: String) {
    submitLogin(role)
    wait(app.staticTexts["@e2e-\(role)"])
    declinePasswordSave()
  }

  func selectTab(_ label: String) {
    let tab = app.descendants(matching: .any).matching(identifier: label).firstMatch
    wait(tab)
    tab.tap()
  }

  func signOut() {
    if !app.buttons["Sign out"].exists { selectTab("Account") }
    tap("Sign out")
    wait(app.buttons["Sign in"])
  }

  func prepare() {
    continueAfterFailure = false
    if system.buttons["Open"].waitForExistence(timeout: 1) { system.buttons["Open"].tap() }
    app.activate()
    if app.buttons["Continue"].waitForExistence(timeout: 6) { app.buttons["Continue"].tap() }
    if app.buttons["Reload"].exists {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.24)).tap()
    }
    declinePasswordSave()
    // A previous shared-link check may have left the public preview open.
    for label in ["Takaisin", "Back"] where app.buttons[label].exists {
      tap(label)
    }
    if app.buttons["Kirjaudu"].exists { tap("English") }
    if !app.buttons["Sign in"].waitForExistence(timeout: 3) { signOut() }
  }

  #if OWNER_REHEARSAL
  func testOwnerRead() throws {
    continueAfterFailure = false
    app.launch()
    if app.buttons["Kirjaudu"].exists { tap("English") }
    if !app.buttons["Sign in"].waitForExistence(timeout: 4) { signOut() }
    wait(app.staticTexts["Rehearsal · Test accounts only"])
    for label in ["Create account", "Forgot your password?", "Continue with Apple", "Continue with Google", "Open test link"] {
      XCTAssertFalse(app.buttons[label].exists, label)
    }
    login("owner")
    let weekend = app.buttons["record-e2e-mobile-weekend"]
    wait(weekend, 25)
    wait(app.staticTexts["Read only"])
    XCTAssertFalse(app.buttons["create-list"].exists)
    app.terminate()
    app.launch()
    wait(weekend, 25)
    weekend.tap()
    let book = app.buttons["record-e2e-mobile-books"]
    wait(book)
    XCTAssertFalse(app.buttons["add-wish"].exists)
    XCTAssertFalse(app.buttons["Share list"].exists)
    book.tap()
    wait(app.staticTexts["A second-hand book"])
    wait(app.descendants(matching: .any).matching(identifier: "Stack of books").firstMatch)
    for label in ["Reserve wish", "Sign in to reserve", "Share wish"] {
      XCTAssertFalse(app.buttons[label].exists, label)
    }
    selectTab("Account")
    XCTAssertFalse(app.buttons["Open test link"].exists)
    tap("Suomi")
    selectTab("Omat listat")
    wait(app.staticTexts["Vain luku"])
    selectTab("Tili")
    tap("English")
    signOut()
    app.terminate()
    app.launch()
    wait(app.buttons["Sign in"])
    login("member")
    selectTab("Reservations")
    let tulips = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Tulips'")).firstMatch
    wait(tulips)
    tulips.tap()
    wait(app.staticTexts["Reserved by you"])
    XCTAssertFalse(app.buttons["Cancel reservation"].exists)
    signOut()
  }
  #endif

  func testWrites() throws {
    prepare()
    login("owner")
    let name = "Summer " + String(UUID().uuidString.prefix(6))
    tap("create-list")
    let title = app.textFields["edit-title"]
    wait(title)
    tap("save-list")
    wait(app.staticTexts["Enter a title."])
    title.tap()
    enter(name, into: title)
    tap("save-list")
    wait(app.buttons["add-wish"], 20)
    wait(app.staticTexts[name])
    tap("add-wish")
    wait(title)
    title.tap()
    enter("Blue bowl", into: title)
    XCUIDevice.shared.press(.home)
    sleep(2)
    app.activate()
    wait(title)
    XCTAssertEqual(title.value as? String, "Blue bowl")
    tap("save-wish")
    wait(app.staticTexts["Blue bowl"], 20)
    tap("reserve-wish")
    wait(app.staticTexts["Reserved by you"])
    selectTab("Reservations")
    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Blue bowl' AND label CONTAINS %@", name)).firstMatch
    wait(row)
    row.tap()
    tap("cancel-reservation")
    let confirm = app.alerts.buttons["Cancel reservation"]
    wait(confirm)
    confirm.tap()
    wait(app.staticTexts["Available"])
    selectTab("Reservations")
    wait(app.staticTexts["My reservations"])
    XCTAssertFalse(row.exists)
    selectTab("My lists")
    wait(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch)
  }

  func testReads() throws {
    prepare()
    login("owner")
    let weekend = app.buttons["record-e2e-mobile-weekend"]
    wait(weekend, 25)
    weekend.tap()
    let tulips = app.buttons["record-e2e-mobile-tulips"]
    wait(tulips)
    XCTAssertTrue(tulips.label.contains("Reserved"))
    XCTAssertFalse(tulips.label.contains("Reserved by you"))
    tulips.tap()
    wait(app.staticTexts["Tulips"])
    wait(app.staticTexts["Reserved"])
    wait(app.descendants(matching: .any).matching(identifier: "A vase of tulips").firstMatch)
    XCUIDevice.shared.press(.home)
    sleep(2)
    app.activate()
    wait(app.staticTexts["Tulips"])
    selectTab("Account")
    tap("Suomi")
    selectTab("Omat listat")
    wait(app.staticTexts["Omat listat"])
    selectTab("Tili")
    tap("English")
    signOut()
    login("member")
    wait(app.staticTexts["My lists"])
    XCTAssertFalse(weekend.exists)
    selectTab("Reservations")
    let reservation = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Tulips'")).firstMatch
    wait(reservation)
    reservation.tap()
    wait(app.staticTexts["Reserved by you"])
    wait(app.descendants(matching: .any).matching(identifier: "A vase of tulips").firstMatch)
    tap("Open list · Weekend favourites")
    wait(tulips)
    XCTAssertFalse(app.buttons["record-e2e-mobile-weekend"].exists)
    signOut()
    login("owner")
    wait(weekend)
    weekend.tap()
    wait(tulips)
  }

  func testSessions() throws {
    prepare()
    login("owner")
    app.terminate()
    app.activate()
    wait(app.staticTexts["@e2e-owner"], 30)
    signOut()
    XCTAssertFalse(app.staticTexts["@e2e-owner"].exists)
    XCTAssertFalse(
      app.staticTexts["Signed out on this iPhone. We couldn’t confirm sign-out on the server."]
        .exists)
    login("member")
    XCTAssertFalse(app.staticTexts["@e2e-owner"].exists)
    XCUIDevice.shared.press(.home)
    sleep(2)
    app.activate()
    wait(app.staticTexts["@e2e-member"])
    declinePasswordSave()
    signOut()
    XCTAssertFalse(
      app.staticTexts["Signed out on this iPhone. We couldn’t confirm sign-out on the server."]
        .exists)
    app.terminate()
    app.activate()
    wait(app.buttons["Sign in"], 30)
    XCTAssertFalse(app.staticTexts["@e2e-member"].exists)
    tap("Suomi")
    wait(app.buttons["Kirjaudu"])
    tap("English")
    tap("Forgot your password?")
    let email = app.textFields["Email"]
    wait(email)
    email.tap()
    wait(app.keyboards.firstMatch, 4)
    enter("member@example.test", into: email)
    XCTAssertEqual(email.value as? String, "member@example.test")
    tap("Send reset link")
    wait(app.staticTexts["If an account matches that email, you will receive a reset link."], 20)
    app.terminate()
    app.activate()
    wait(app.buttons["Sign in"], 30)
  }
}
