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
    XCTAssertTrue(item.exists || item.waitForExistence(timeout: timeout), item.description)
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
        // The password sheet can still be animating when the button appears.
        decline.tap()
        if !decline.waitForNonExistence(timeout: 2), decline.exists, decline.isHittable { decline.tap() }
        XCTAssertTrue(decline.waitForNonExistence(timeout: 5))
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
    #if !OWNER_REHEARSAL
    if !app.textFields["Email"].exists { tap("Sign in") }
    #endif
    submitLogin(role)
    wait(app.staticTexts["@e2e-\(role)"])
    declinePasswordSave()
    // The password sheet can still intercept the first tap while dismissing.
    let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: app.buttons["Account"].firstMatch)
    wait(for: [ready], timeout: 6)
  }

  func selectTab(_ label: String) {
    let native = app.tabBars.buttons[label]
    let tab = native.exists ? native : app.descendants(matching: .any).matching(identifier: label).firstMatch
    wait(tab)
    tab.tap()
  }

  func signOut() {
    if !app.buttons["Sign out"].exists { selectTab("Account") }
    tap("Sign out")
    let confirm = app.alerts.buttons["Sign out"]
    wait(confirm)
    confirm.tap()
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
    // A previous review may have persisted Finnish before signing out.
    if app.buttons["Omat listat"].exists {
      if !app.buttons["Kieli ja ulkoasu"].exists { selectTab("Tili") }
      tap("Kieli ja ulkoasu")
      tap("English")
      tap("System")
      tap("Back")
    }
    if app.buttons["Kirjaudu"].exists {
      if app.buttons["Kieli ja ulkoasu"].exists {
        tap("Kieli ja ulkoasu")
        tap("English")
        tap("Back")
      } else {
        tap("English")
      }
    }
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
    tap("Language and appearance")
    tap("Suomi")
    selectTab("Omat listat")
    wait(app.staticTexts["Vain luku"])
    selectTab("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("Back")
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

  func capture(_ name: String, includeKeyboard: Bool = false) {
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.6))
    let attachment = XCTAttachment(screenshot: includeKeyboard ? XCUIScreen.main.screenshot() : app.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  // Only for a disposable English simulator, before and after uninstall.
  func testFreshPreferences() throws {
    continueAfterFailure = false
    if system.buttons["Open"].waitForExistence(timeout: 2) { system.buttons["Open"].tap() }
    app.activate()
    if app.buttons["Continue"].waitForExistence(timeout: 7) { app.buttons["Continue"].tap() }
    if app.buttons["Reload"].exists {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.24)).tap()
    }
    wait(app.buttons["Sign in"], 30)
    tap("Language and appearance")
    XCTAssertTrue(app.buttons["English"].isSelected)
    XCTAssertTrue(app.buttons["System"].isSelected)
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    wait(app.buttons["Kirjaudu"])
    app.terminate()
    app.activate()
    wait(app.buttons["Kirjaudu"], 30)
    tap("Kieli ja ulkoasu")
    XCTAssertTrue(app.buttons["Tumma"].isSelected)
  }

  func testHome() throws {
    prepare()
    wait(app.buttons["Create a free account"])
    XCTAssertFalse(app.buttons["My lists"].exists)
    capture("Home")
    tap("Create a free account")
    wait(app.textFields["Username"])
    tap("Back")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    wait(app.buttons["Kirjaudu"])
    capture("Etusivu")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Browse wishlists")
    wait(app.buttons["record-e2e-mobile-weekend"])
    capture("Public lists")
    tap("People")
    wait(app.buttons["record-person-e2e-owner"])
    tap("Wishes")
    wait(app.buttons["record-e2e-mobile-books"])
    XCTAssertFalse(app.buttons["record-e2e-mobile-tulips"].exists)
    tap("record-e2e-mobile-books")
    wait(app.buttons["Sign in to reserve"])
    capture("Public wish")
    tap("Sign in to reserve")
    wait(app.textFields["Email"])
    tap("Back")
    wait(app.buttons["Sign in to reserve"])
    XCTAssertFalse(app.buttons["reserve-wish"].exists)
    tap("Back")
    wait(app.buttons["record-e2e-mobile-books"])
    XCTAssertTrue(app.buttons["Wishes"].isSelected)
    tap("Back")
    wait(app.buttons["Create a free account"])
    app.swipeUp()
    app.swipeUp()
    wait(app.staticTexts["Wishes for a day off"])
    capture("Examples")
    login("owner")
    wait(app.buttons["create-list"])
    tap("Wishlist · Home")
    wait(app.buttons["Browse wishlists"])
    capture("Signed in")
    tap("Account")
    wait(app.buttons["Profile and settings"])
    tap("Back")
    tap("Browse wishlists")
    wait(app.buttons["record-e2e-mobile-weekend"])
    tap("Wishlist · Home")
    tap("home-favorites")
    wait(app.buttons["People"])
    tap("Wishlist · Home")
    tap("home-lists")
    wait(app.buttons["create-list"])
    tap("Wishlist · Home")
    tap("Create list")
    wait(app.textFields["edit-title"])
    tap("Cancel")
    tap("My reservations")
    wait(app.staticTexts["My reservations"])
    signOut()
    wait(app.buttons["Create a free account"])
    XCTAssertFalse(app.buttons["My lists"].exists)
  }

  func testSearchTiming() throws {
    prepare()
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Selaa toivelistoja")
    let weekend = app.buttons["record-e2e-mobile-weekend"]
    wait(weekend)
    capture("Selaa")
    let field = app.textFields["collection-search"]
    if !field.isHittable { app.swipeUp() }
    field.tap()
    enter("week", into: field)
    // Let the first debounced request leave before sending a second one.
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.6))
    enter("z", into: field)
    wait(app.staticTexts["Ei osumia."])
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 2.4))
    XCTAssertFalse(weekend.exists)
    XCTAssertTrue(app.keyboards.firstMatch.exists)
    XCTAssertEqual(field.value as? String, "weekz")
    capture("Ei osumia")
    tap("Näytä kaikki")
    wait(weekend)
    tap("Toiveet")
    wait(app.buttons["record-e2e-mobile-books"])
    tap("collection-filters")
    capture("Suodattimet")
    tap("Tärkeys")
    tap("Peruuta")
    XCTAssertTrue(app.buttons["Toiveet"].isSelected)
    wait(app.buttons["record-e2e-mobile-books"])
    tap("Takaisin")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
  }

  func testTabMotion() {
    prepare()
    login("owner")
    func point(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate {
      app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
    }
    func selected(_ item: XCUIElement) {
      let predicate = NSPredicate(format: "isSelected == true")
      wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: item)], timeout: 6)
    }
    let bar = app.tabBars.firstMatch
    let weekend = app.buttons["record-e2e-mobile-weekend"]
    let books = app.buttons["record-e2e-mobile-books"]
    selectTab("Browse")
    wait(weekend)
    let search = app.textFields["collection-search"]
    let y = search.frame.minY
    let wishes = app.buttons["Wishes"]
    let lists = app.buttons["Lists"]
    // Both a slow drag and a quick release should reach the same result.
    point(0.82, 0.54).press(forDuration: 0.06, thenDragTo: point(0.2, 0.54),
                            withVelocity: .slow, thenHoldForDuration: 0.15)
    selected(wishes)
    wait(books)
    let chip = wishes.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.5))
    chip.press(forDuration: 0.05, thenDragTo: chip.withOffset(CGVector(dx: 122, dy: 0)))
    selected(lists)
    wait(weekend)
    point(0.81, 0.61).press(forDuration: 0.05, thenDragTo: point(0.2, 0.61),
                            withVelocity: .fast, thenHoldForDuration: 0)
    selected(wishes)
    wait(books)
    let people = app.buttons["People"]
    point(0.82, 0.57).press(forDuration: 0.06, thenDragTo: point(0.2, 0.57))
    selected(people)
    point(0.2, 0.57).press(forDuration: 0.06, thenDragTo: point(0.82, 0.57))
    selected(wishes)
    wait(books)
    XCTAssertEqual(search.frame.minY, y, accuracy: 1)
    if bar.exists {
      let browse = bar.buttons["Browse"]
      let favorites = bar.buttons["Favorites"]
      let mine = bar.buttons["My lists"]
      let reservations = bar.buttons["Reservations"]
      selected(browse)
      // Releasing off the bar must leave the page and the lens together.
      browse.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        .press(forDuration: 0.1, thenDragTo: point(0.71, 0.64))
      selected(browse)
      XCTAssertTrue(wishes.isSelected)
      browse.press(forDuration: 0.1, thenDragTo: favorites)
      wait(app.staticTexts["Favorites"])
      selected(favorites)
      XCUIDevice.shared.press(.home)
      app.activate()
      wait(app.staticTexts["Favorites"])
      selected(favorites)
      capture("Favorites after resume")
      #if targetEnvironment(simulator)
      let appearance = XCUIDevice.shared.appearance
      XCUIDevice.shared.appearance = appearance == .light ? .dark : .light
      capture("Favorites after appearance change")
      selected(favorites)
      XCUIDevice.shared.appearance = appearance
      capture("Favorites with original appearance")
      #endif
      // Short and empty categories still have a full-width swipe surface.
      tap("Lists")
      selected(lists)
      point(0.82, 0.57).press(forDuration: 0.06, thenDragTo: point(0.2, 0.57))
      selected(wishes)
      point(0.82, 0.57).press(forDuration: 0.06, thenDragTo: point(0.2, 0.57))
      selected(people)
      point(0.2, 0.57).press(forDuration: 0.06, thenDragTo: point(0.82, 0.57))
      selected(wishes)
      point(0.2, 0.57).press(forDuration: 0.06, thenDragTo: point(0.82, 0.57))
      selected(lists)
      selected(favorites)
      favorites.press(forDuration: 0.1, thenDragTo: mine)
      wait(app.staticTexts["My lists"])
      selected(mine)
      mine.press(forDuration: 0.1, thenDragTo: reservations)
      wait(app.staticTexts["My reservations"])
      selected(reservations)
      reservations.press(forDuration: 0.1, thenDragTo: browse)
      selected(browse)
      selected(wishes)
      wait(books)
    }
    // Swipes starting on cards must still allow hold and tap as separate gestures.
    books.press(forDuration: 0.8)
    let quickCopy = app.buttons["quick-copy"]
    wait(quickCopy)
    point(0.4, 0.22).tap()
    XCTAssertTrue(quickCopy.waitForNonExistence(timeout: 4))
    wait(books)
    books.tap()
    tap("Back")
    wait(books)
    signOut()
  }

  func testTabPhotos() {
    prepare()
    login("owner")
    tap("Account")
    tap("Language and appearance")
    tap("Suomi")
    selectTab("Omat listat")
    let weekend = app.buttons["record-e2e-mobile-weekend"]
    wait(weekend)
    for _ in 0..<2 {
      selectTab("Selaa")
      wait(app.buttons["Toiveet"])
      wait(weekend)
      selectTab("Omat listat")
      wait(weekend)
    }
    for _ in 0..<3 {
      selectTab("Selaa")
      wait(app.buttons["Toiveet"])
      if !app.buttons["Toiveet"].isSelected { tap("Toiveet") }
      wait(app.buttons["record-e2e-mobile-books"])
      selectTab("Omat listat")
      wait(weekend)
      selectTab("Varaukset")
      wait(app.staticTexts["Omat varaukset"])
      selectTab("Omat listat")
      wait(weekend)
    }
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("Back")
    signOut()
  }

  func testAccountTransitions() {
    prepare()
    login("owner")
    tap("Account")
    let email = app.staticTexts["Email, owner@example.test"].firstMatch
    let profile = app.buttons["Profile and settings"].firstMatch
    let preferences = app.buttons["Language and appearance"].firstMatch
    wait(email)
    wait(profile)
    let profileY = profile.frame.minY
    let preferencesY = preferences.frame.minY
    for swipe in [false, true] {
      for section in [profile, preferences] {
        section.tap()
        wait(app.buttons["Back"])
        if section === profile {
          wait(app.buttons["edit-profile"])
          wait(email)
        } else {
          wait(app.buttons["Email language, English"].firstMatch)
        }
        XCTAssertFalse(app.buttons["Sign out"].exists)
        if swipe {
          let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.53))
          let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.87, dy: 0.53))
          edge.press(forDuration: 0.05, thenDragTo: end)
        } else {
          tap("Back")
        }
        wait(profile)
        XCTAssertTrue(email.exists)
        XCTAssertEqual(profile.frame.minY, profileY, accuracy: 1)
        XCTAssertEqual(preferences.frame.minY, preferencesY, accuracy: 1)
      }
    }
    signOut()
  }

  func testNavigation() throws {
    func swipeBack() {
      let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.53))
      let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.87, dy: 0.53))
      edge.press(forDuration: 0.05, thenDragTo: end)
    }
    prepare()
    login("owner")
    wait(app.buttons["create-list"])
    let toggle = app.switches["Include lists I’ve been given access to"]
    wait(toggle)
    wait(app.buttons["record-e2e-mobile-weekend"])
    capture("My lists")
    // Refresh in place. The owner row and switch should survive the round trip.
    app.swipeDown()
    wait(app.buttons["record-e2e-mobile-weekend"])
    XCTAssertTrue(toggle.exists)
    toggle.tap()
    wait(app.staticTexts["No shared lists yet."])
    toggle.tap()
    wait(app.buttons["record-e2e-mobile-weekend"])
    tap("Wishlist · Home")
    wait(app.buttons["Browse wishlists"])
    swipeBack()
    tap("record-e2e-mobile-weekend")
    wait(app.buttons["add-wish"])
    wait(app.staticTexts["Current wishes"])
    capture("List")
    // Switch with both tabs nested. The saved position must survive a fresh read.
    app.swipeUp()
    let book = app.buttons["record-e2e-mobile-books"]
    wait(book)
    let bookY = book.frame.minY
    selectTab("Browse")
    wait(app.buttons["Lists"], 25)
    capture("Browse")
    tap("Wishes")
    wait(app.buttons["record-e2e-mobile-books"])
    capture("Cards")
    tap("record-e2e-mobile-books")
    wait(app.staticTexts["A second-hand book"])
    let photo = app.buttons["Stack of books"]
    wait(photo)
    let initialHeight = photo.frame.height
    photo.tap()
    XCTAssertGreaterThanOrEqual(photo.frame.height, initialHeight)
    photo.tap()
    capture("Wish")
    tap("report-options")
    wait(app.buttons["report-image"])
    XCTAssertEqual(app.buttons["report-image"].label, "Report wish photo")
    capture("Report options")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.23, dy: 0.22)).tap()
    XCTAssertTrue(app.buttons["report-image"].waitForNonExistence(timeout: 4))
    tap("report-options")
    wait(app.buttons["report-image"])
    tap("report-image")
    wait(app.buttons["send-report"])
    XCTAssertFalse(app.buttons["send-report"].isEnabled)
    tap("Cancel")
    XCTAssertTrue(app.buttons["send-report"].waitForNonExistence(timeout: 4))
    wait(app.buttons["reserve-wish"])
    tap("reserve-wish")
    wait(app.buttons["confirm-reservation"])
    capture("Confirm")
    tap("Cancel")
    wait(app.buttons["reserve-wish"])
    selectTab("Favorites")
    wait(app.buttons["People"])
    tap("People")
    wait(app.buttons["People"])
    XCTAssertTrue(app.buttons["People"].isSelected)
    selectTab("Reservations")
    wait(app.staticTexts["My reservations"])
    tap("Account")
    wait(app.buttons["Profile and settings"])
    wait(app.staticTexts["Email, owner@example.test"])
    capture("Account")
    tap("Profile and settings")
    wait(app.staticTexts["Verified account"])
    selectTab("Favorites")
    wait(app.buttons["People"])
    selectTab("Reservations")
    wait(app.staticTexts["My reservations"])
    XCTAssertFalse(app.buttons["Sign out"].exists)
    XCTAssertFalse(app.activityIndicators.firstMatch.exists)
    tap("Account")
    wait(app.buttons["Profile and settings"])
    selectTab("Favorites")
    selectTab("Reservations")
    wait(app.staticTexts["My reservations"])
    XCTAssertFalse(app.buttons["Sign out"].exists)
    selectTab("My lists")
    wait(app.buttons["add-wish"])
    wait(book)
    XCTAssertEqual(book.frame.minY, bookY, accuracy: 2)
    app.swipeDown()
    selectTab("Browse")
    wait(app.staticTexts["A second-hand book"])
    selectTab("Browse")
    wait(app.buttons["Wishes"])
    XCTAssertTrue(app.buttons["Wishes"].isSelected)
    selectTab("Favorites")
    wait(app.buttons["People"])
    XCTAssertTrue(app.buttons["People"].isSelected)
    tap("Account")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    wait(app.buttons["Takaisin"])
    capture("Preferences")
    tap("Takaisin")
    wait(app.buttons["Kieli ja ulkoasu"])
    capture("Tili")
    tap("Takaisin")
    wait(app.buttons["Ihmiset"])
    XCTAssertTrue(app.buttons["Ihmiset"].isSelected)
    capture("Suosikit")
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    selectTab("My lists")
    tap("add-wish")
    let title = app.textFields["edit-title"]
    wait(title)
    title.tap()
    enter("Draft", into: title)
    swipeBack()
    tap("Keep editing")
    XCTAssertEqual(title.value as? String, "Draft")
    tap("Cancel")
    tap("Discard")
    wait(app.buttons["add-wish"])
    swipeBack()
    wait(app.buttons["create-list"])
    signOut()
    XCTAssertFalse(app.buttons["Favorites"].exists)
  }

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
    tap("confirm-reservation")
    wait(app.staticTexts["Reserved by you"])
    selectTab("Reservations")
    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Blue bowl' AND label CONTAINS %@", name)).firstMatch
    wait(row)
    capture("Reservations")
    let reservationId = String(row.identifier.dropFirst("record-".count))
    tap("release-\(reservationId)")
    wait(app.buttons["confirm-release"])
    capture("Release")
    tap("Cancel")
    wait(row)
    row.tap()
    tap("Who sees what?")
    capture("Privacy")
    tap("Visitor")
    wait(app.staticTexts["This wish is no longer available."])
    tap("Back")
    tap("cancel-reservation")
    tap("confirm-release")
    wait(app.staticTexts["Available"])
    // Fast confirmations must return to a visible wish, even when iOS is
    // still animating the previous screen. Do not insert waits between taps.
    for _ in 0..<2 {
      tap("reserve-wish")
      tap("confirm-reservation")
      wait(app.staticTexts["Reserved by you"])
      tap("cancel-reservation")
      tap("confirm-release")
      wait(app.staticTexts["Available"])
    }
    tap("reserve-wish")
    tap("confirm-reservation")
    wait(app.staticTexts["Reserved by you"])
    selectTab("Reservations")
    wait(row)
    let freshId = String(row.identifier.dropFirst("record-".count))
    XCTAssertNotEqual(freshId, reservationId)
    tap("release-\(freshId)")
    tap("confirm-release")
    wait(app.staticTexts["My reservations"])
    let refreshed = app.buttons.matching(NSPredicate(
      format: "identifier BEGINSWITH 'record-' OR label == 'Browse wishlists'"
    )).firstMatch
    wait(refreshed)
    XCTAssertFalse(row.exists)
    selectTab("My lists")
    wait(app.staticTexts["Blue bowl"])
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
    if !tulips.isHittable { app.swipeUp() }
    tulips.tap()
    wait(app.staticTexts["Tulips"])
    wait(app.staticTexts["Reserved"])
    wait(app.descendants(matching: .any).matching(identifier: "A vase of tulips").firstMatch)
    XCUIDevice.shared.press(.home)
    sleep(2)
    app.activate()
    wait(app.staticTexts["Tulips"])
    selectTab("Account")
    tap("Language and appearance")
    tap("Suomi")
    selectTab("Omat listat")
    wait(app.staticTexts["Omat listat"])
    selectTab("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("Back")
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
    tap("Sign in")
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
