
// Appended to the disposable XCTest host only. The browser test waits for the
// simulator at each step. No test hooks or fixture URLs ship in the app.
@available(iOS 17.0, *)
extension Sessions {
  func checkpoint(_ name: String) {
    let ready = expectation(description: name)
    let url = URL(string: "CHECK_URL/" + name)!
    URLSession.shared.dataTask(with: url) { _, response, error in
      XCTAssertNil(error)
      XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204, name)
      ready.fulfill()
    }.resume()
    wait(for: [ready], timeout: 40)
  }

  // The simulator scheme exercises the same parser and screens as an HTTPS
  // handoff. Signed Universal Links need a separate physical-device check.
  func testSharedLinks() throws {
    prepare()
    func follow(_ name: String) {
      checkpoint(name)
      for host in [system, app] {
        let open = host.buttons["Open"].firstMatch
        if open.waitForExistence(timeout: 1) {
          open.tap()
          break
        }
      }
    }
    follow("list")
    wait(app.staticTexts["Weekend favourites"], 24)
    tap("Jaa lista")
    tap("Kopioi linkki")
    wait(app.staticTexts["Linkki kopioitu"])
    follow("private")
    wait(app.staticTexts["This item is no longer available to you."])
    XCTAssertFalse(app.staticTexts["Private wish"].exists)
    follow("wish")
    wait(app.staticTexts["A second-hand book"])
    XCTAssertFalse(app.buttons["reserve-wish"].exists)
    tap("Share wish")
    tap("Copy link")
    wait(app.staticTexts["Link copied"])
    tap("Share…")
    // Sharing actions may appear as cells or buttons. Never select one.
    let shareAction = app.descendants(matching: .any).matching(
      NSPredicate(format: "label IN %@", ["Copy", "Open in Safari", "127.0.0.1"])
    ).firstMatch
    wait(shareAction, 6)
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15)).tap()
    XCTAssertTrue(shareAction.waitForNonExistence(timeout: 5))
    wait(app.staticTexts["A second-hand book"])
    tap("Sign in to reserve")
    submitLogin("member")
    wait(app.buttons["reserve-wish"], 24)
    declinePasswordSave()
    wait(app.staticTexts["A second-hand book"])
    wait(app.staticTexts["Available"])
    let reserve = app.buttons["reserve-wish"].firstMatch
    XCTAssertTrue(reserve.isEnabled && reserve.isHittable)
    reserve.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    wait(app.staticTexts["Reserved by you"], 25)
    tap("cancel-reservation")
    let confirm = app.alerts.buttons["Cancel reservation"]
    wait(confirm)
    confirm.tap()
    wait(app.staticTexts["Available"])
    follow("mine")
    wait(app.staticTexts["Tulips"])
    wait(app.staticTexts["Reserved by you"])
    follow("privateCopy")
    wait(app.staticTexts["Private wish"])
    tap("Share wish")
    tap("Copy link")
    wait(app.staticTexts["Link copied"])
    signOut()
    follow("reopen")
    wait(app.staticTexts["This item is no longer available to you."])
    XCTAssertFalse(app.staticTexts["Private wish"].exists)
    follow("race")
    wait(app.staticTexts["Shared notebook"])
    wait(app.staticTexts["Available"])
    tap("Sign in to reserve")
    wait(app.textFields["Email"])
    checkpoint("taken")
    submitLogin("member")
    // An ordinary visitor loses access when another account reserves the wish.
    wait(app.staticTexts["This item is no longer available to you."], 24)
    declinePasswordSave()
    XCTAssertFalse(app.staticTexts["Shared notebook"].exists)
    XCTAssertFalse(app.buttons["reserve-wish"].exists)
    XCTAssertFalse(app.buttons["cancel-reservation"].exists)
    XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'link-rival-'")).firstMatch.exists)
    signOut()
  }

  #if OWNER_REHEARSAL
  func testOwnerCreate() throws {
    continueAfterFailure = false
    app.launch()
    if app.buttons["Kirjaudu"].exists { tap("English") }
    if !app.buttons["Sign in"].waitForExistence(timeout: 4) { signOut() }
    wait(app.staticTexts["Rehearsal · Test accounts only"])
    login("pilot" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(6)))
    wait(app.staticTexts["Private lists only"])
    tap("create-list")
    let title = app.textFields["edit-title"]
    wait(title)
    wait(app.staticTexts["Private list · Premium"])
    XCTAssertFalse(app.buttons["Public"].exists)
    title.tap()
    enter("Reading nook", into: title)
    tap("save-list")
    wait(app.buttons["add-wish"], 20)
    XCTAssertFalse(app.buttons["Share list"].exists)
    tap("add-wish")
    wait(title)
    title.tap()
    enter("Desk lamp", into: title)
    tap("save-wish")
    wait(app.staticTexts["Desk lamp"], 20)
    XCTAssertFalse(app.buttons["reserve-wish"].exists)
    XCTAssertFalse(app.buttons["Share wish"].exists)
    checkpoint("web-edit")
    tap("Refresh")
    wait(app.staticTexts["Green desk lamp"])
    app.terminate()
    app.launch()
    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Reading nook'")).firstMatch
    wait(row)
    row.tap()
    wait(app.buttons["add-wish"])
    wait(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Green desk lamp'")).firstMatch)
    signOut()
  }
  #endif

  func testCrossDevice() throws {
    prepare()
    login("cross" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(6)))
    let title = app.textFields["edit-title"]
    tap("create-list")
    wait(title)
    title.tap()
    enter("Lake house", into: title)
    tap("save-list")
    tap("add-wish")
    wait(title)
    title.tap()
    enter("Yellow canoe", into: title)
    tap("save-wish")
    wait(app.staticTexts["Available"])
    checkpoint("web-reserve")
    tap("Refresh")
    wait(app.staticTexts["Reserved"])
    XCTAssertFalse(app.buttons["cancel-reservation"].exists)
    checkpoint("web-cancel")
    tap("Refresh")
    wait(app.staticTexts["Available"])
    selectTab("Reservations")
    let entry = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Starter wish'")).firstMatch
    wait(entry)
    entry.tap()
    tap("Open list · Cabin weekend")
    let bag = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Travel bag'")).firstMatch
    wait(bag)
    if !bag.isHittable { app.swipeUp() }
    bag.tap()
    wait(app.staticTexts["Available"])
    tap("reserve-wish")
    #if INTERRUPT_RESERVATION
    wait(app.staticTexts["Save not confirmed"], 35)
    wait(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'reach Wishlist'")).firstMatch)
    XCTAssertFalse(app.buttons["Retry the same save"].exists)
    XCTAssertFalse(app.staticTexts["Reserved by you"].exists)
    checkpoint("reconnect")
    tap("Check again")
    #endif
    wait(app.staticTexts["Reserved by you"], 25)
    checkpoint("phone-reserved")
    XCUIDevice.shared.press(.home)
    sleep(2)
    app.activate()
    wait(app.staticTexts["Reserved by you"])
    tap("cancel-reservation")
    let confirm = app.alerts.buttons["Cancel reservation"]
    wait(confirm)
    confirm.tap()
    wait(app.staticTexts["Available"])
    checkpoint("phone-canceled")
    signOut()
  }
}
