
// Appended to the disposable XCTest host only. The browser test waits for the
// simulator at each step. No test hooks or fixture URLs ship in the app.
@available(iOS 17.0, *)
extension Sessions {
  private func copyWishLink() {
    tap("Share wish")
    let nativeCopy = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Copy'")).firstMatch
    wait(nativeCopy, 10)
    nativeCopy.tap()
    XCTAssertTrue(nativeCopy.waitForNonExistence(timeout: 8))
  }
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

  private func auditProfile() throws {
    try app.performAccessibilityAudit { issue in
      print("Audit issue", issue.compactDescription, issue.element?.label ?? "unidentified", issue.element?.frame ?? .zero)
      return false
    }
  }

  func testAccountReview() throws {
    prepare()
    let role = "profile" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(8))
    func reveal(_ item: XCUIElement) {
      wait(item)
      for _ in 0..<5 {
        if item.isHittable { return }
        if item.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      XCTAssertTrue(item.isHittable, item.description)
    }
    func choose(_ label: String) {
      let button = app.buttons[label].firstMatch
      reveal(button)
      button.tap()
    }
    tap("Sign in")
    wait(app.textFields["Email"])
    wait(app.secureTextFields["Password"])
    capture("Sign in")
    try auditProfile()
    checkpoint("largeEntry")
    capture("Sign in at maximum text")
    let headingHeight = app.staticTexts["Sign in"].firstMatch.frame.height
    XCTAssertGreaterThan(headingHeight, 0)
    try auditProfile()
    choose("Suomi")
    wait(app.textFields["Sähköposti"])
    capture("Kirjaudu")
    XCTAssertEqual(app.staticTexts["Kirjaudu"].firstMatch.frame.height, headingHeight, accuracy: 3)
    try auditProfile()
    choose("English")
    checkpoint("normalEntry")
    login(role)
    tap("Account")
    let address = "Email, " + role + "@example.test"
    wait(app.staticTexts[address])
    capture("Account review")
    try auditProfile()
    checkpoint("large")
    wait(app.buttons["Profile and settings"])
    capture("Account at maximum text")
    try auditProfile()
    // Back must reveal the same part of a long Account menu.
    app.swipeUp()
    let preferences = app.buttons["Language and appearance"].firstMatch
    reveal(preferences)
    let menuY = preferences.frame.minY
    preferences.tap()
    wait(app.buttons["Email language, English"].firstMatch)
    tap("Back")
    wait(preferences)
    XCTAssertEqual(preferences.frame.minY, menuY, accuracy: 1)
    choose("Profile and settings")
    wait(app.buttons["Change password"])
    choose("edit-profile")
    let name = app.textFields["profile-name"]
    wait(name)
    XCTAssertEqual(name.label, "Display name")
    XCTAssertFalse(app.buttons["Favorites"].exists)
    capture("Editor at maximum text")
    try auditProfile()
    reveal(name)
    name.tap()
    enter("Draft", into: name)
    capture("Large text keyboard", includeKeyboard: true)
    tap("Cancel")
    tap("Keep editing")
    XCUIDevice.shared.press(.home)
    sleep(1)
    app.activate()
    wait(name)
    XCTAssertEqual(name.value as? String, "Draft")
    tap("Cancel")
    tap("Discard")
    choose("Change password")
    wait(app.secureTextFields["Current password"])
    XCTAssertEqual(app.secureTextFields.count, 3)
    capture("Password at maximum text")
    try auditProfile()
    choose("Save changes")
    wait(app.keyboards.firstMatch)
    wait(app.staticTexts["Enter your current password."])
    capture("Password validation", includeKeyboard: true)
    tap("Cancel")
    tap("Back")
    choose("Language and appearance")
    choose("Dark")
    choose("Suomi")
    wait(app.buttons["Sähköpostien kieli, English"])
    XCTAssertTrue(app.buttons["Suomi"].firstMatch.isSelected)
    capture("Kieli ja ulkoasu")
    try auditProfile()
    reveal(app.buttons["Sähköpostien kieli, English"].firstMatch)
    XCTAssertTrue(app.buttons["Sähköpostien kieli, English"].firstMatch.isSelected)
    capture("Sähköpostien kieli")
    tap("Takaisin")
    wait(app.staticTexts["Sähköposti, " + role + "@example.test"])
    capture("Tili")
    try auditProfile()
    choose("Profiili ja asetukset")
    choose("edit-profile")
    wait(name)
    XCTAssertEqual(name.label, "Näyttönimi")
    XCTAssertEqual(name.value as? String ?? "", "")
    capture("Muokkaa profiilia")
    try auditProfile()
    tap("Peruuta")
    tap("Takaisin")
    choose("Kieli ja ulkoasu")
    choose("English")
    choose("System")
    tap("Back")
    checkpoint("standard")
    tap("Profile and settings")
    tap("edit-profile")
    wait(name)
    name.tap()
    enter("Private", into: name)
    XCUIDevice.shared.press(.home)
    checkpoint("revoke")
    app.activate()
    wait(app.textFields["Email"], 30)
    XCTAssertFalse(name.exists)
    XCTAssertFalse(app.staticTexts[address].exists)
    XCTAssertFalse(app.buttons["Favorites"].exists)
    capture("Expired session")
    tap("Back")
  }

  func testIdentities() throws {
    prepare()
    let role = "id" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(6))
    login(role)
    tap("Account")
    tap("Profile and settings")
    wait(app.buttons["Connect Google"])
    wait(app.buttons["Connect Apple"])
    XCTAssertEqual(app.secureTextFields.count, 0)
    capture("Sign-in options")
    tap("Connect Apple")
    let apple = app.secureTextFields["Connect Apple, Current password"]
    wait(apple)
    apple.tap()
    enter("draft", into: apple)
    tap("Connect Google")
    let google = app.secureTextFields["Connect Google, Current password"]
    wait(google)
    XCTAssertEqual(app.secureTextFields.count, 1)
    XCTAssertEqual(google.value as? String ?? "", "")
    let submit = app.buttons["Continue with Google"].firstMatch
    XCTAssertFalse(submit.isEnabled)
    google.tap()
    enter("wrong", into: google)
    tap("Continue with Google")
    wait(app.staticTexts["Incorrect current password"])
    XCTAssertFalse(submit.isEnabled)
    XCTAssertEqual(google.value as? String ?? "", "")
    capture("Google password check")
    try auditProfile()
    tap("Cancel")
    XCTAssertFalse(google.exists)
    XCTAssertFalse(app.staticTexts["Incorrect current password"].exists)
    tap("Back")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Profiili ja asetukset")
    tap("Yhdistä Apple-tili")
    wait(app.secureTextFields["Yhdistä Apple-tili, Nykyinen salasana"])
    wait(app.buttons["Yhdistä Google-tili"])
    capture("Yhdistä Apple-tili")
    XCTAssertTrue(app.buttons["Peruuta"].firstMatch.isHittable)
    try auditProfile()
    tap("Peruuta")
    // Apple's system button uses the native app language. Check both the
    // in-app language switch and a Finnish launch without changing iOS settings.
    app.launchArguments = ["-AppleLanguages", "(fi)", "-AppleLocale", "fi_FI"]
    app.launch()
    app.launchArguments = []
    wait(app.buttons["Tili"].firstMatch, 30)
    tap("Tili")
    tap("Profiili ja asetukset")
    tap("Yhdistä Apple-tili")
    wait(app.secureTextFields["Yhdistä Apple-tili, Nykyinen salasana"])
    capture("Apple suomeksi")
    tap("Peruuta")
    tap("Takaisin")
    checkpoint("linked")
    tap("Profiili ja asetukset")
    wait(app.staticTexts["Apple-tili on yhdistetty."])
    wait(app.staticTexts["Google-tili on yhdistetty Wishlist-tiliisi."])
    XCTAssertFalse(app.buttons["Yhdistä Apple-tili"].exists)
    XCTAssertFalse(app.buttons["Yhdistä Google-tili"].exists)
    XCTAssertEqual(app.secureTextFields.count, 0)
    capture("Yhdistetyt tilit")
    tap("Takaisin")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    signOut()
  }

  func testPasswordSetup() throws {
    prepare()
    let role = "pw" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(6))
    login(role)
    tap("Account")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Profiili ja asetukset")
    tap("Vaihda salasana")
    wait(app.secureTextFields["Nykyinen salasana"])
    capture("Vaihda salasana")
    try auditProfile()
    tap("Peruuta")
    tap("Takaisin")
    checkpoint("provider")
    tap("Profiili ja asetukset")
    let send = "Lähetä linkki salasanan asettamiseen"
    wait(app.buttons[send])
    XCTAssertFalse(app.buttons["Vaihda salasana"].exists)
    capture("Aseta salasana")
    tap(send)
    wait(app.staticTexts["Jos uusi linkki voidaan lähettää, saat sen tilisi sähköpostiosoitteeseen. Aseta salasana uusimmalla linkillä."], 20)
    let cooldown = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", send)).firstMatch
    XCTAssertFalse(cooldown.isEnabled)
    if !cooldown.isHittable { app.swipeUp() }
    capture("Linkki lähetetty")
    XCUIDevice.shared.press(.home)
    checkpoint("reset")
    app.activate()
    wait(app.textFields["Sähköposti"], 30)
    XCTAssertFalse(app.buttons["Suosikit"].exists)
    tap("English")
    login(role)
    tap("Account")
    tap("Profile and settings")
    wait(app.buttons["Change password"])
    tap("Back")
    tap("Language and appearance")
    tap("System")
    tap("Back")
    signOut()
  }

  func testPassword() throws {
    prepare()
    let role = "pw" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(6))
    login(role)
    tap("Account")
    tap("Profile and settings")
    tap("Change password")
    let current = app.secureTextFields["Current password"]
    let newPassword = app.secureTextFields["New password"]
    let confirm = app.secureTextFields["Confirm password"]
    let replacement = "Local-only-73!"
    wait(current)
    capture("Change password")
    try auditProfile()
    current.tap()
    wait(app.keyboards.firstMatch, 4)
    enter("wrong", into: current)
    newPassword.tap()
    enter(replacement, into: newPassword)
    tap("Save changes")
    wait(app.staticTexts["Passwords do not match"])
    confirm.tap()
    enter(replacement, into: confirm)
    tap("Save changes")
    wait(app.staticTexts["Incorrect current password"])
    checkpoint("unchanged")
    tap("Cancel")
    tap("Keep editing")
    wait(current)
    tap("Cancel")
    tap("Discard")
    tap("Change password")
    wait(current)
    current.tap()
    wait(app.keyboards.firstMatch, 4)
    enter("Fixture-only-password!", into: current)
    newPassword.tap()
    enter(replacement, into: newPassword)
    confirm.tap()
    enter(replacement, into: confirm)
    tap("Save changes")
    wait(app.staticTexts["Password changed. Your other sessions have been signed out."], 20)
    declinePasswordSave()
    XCTAssertFalse(current.exists)
    capture("Changed")
    checkpoint("changed")
    tap("Done")
    wait(app.buttons["Change password"])
    app.terminate()
    app.activate()
    wait(app.staticTexts["@e2e-" + role], 30)
    signOut()
    tap("Sign in")
    tap("Forgot your password?")
    let email = app.textFields["Email"]
    wait(email)
    email.tap()
    wait(app.keyboards.firstMatch, 4)
    enter(role + "@example.test", into: email)
    tap("Send reset link")
    wait(app.staticTexts["If an account matches that email, you will receive a reset link."], 20)
    checkpoint("recovery")
    tap("Sign in")
    wait(app.secureTextFields["Password"])
    XCTAssertEqual(email.value as? String, role + "@example.test")
    tap("Back")
  }

  func testPreferences() throws {
    prepare()
    let suffix = String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(8))
    func selected(_ label: String) {
      let button = app.buttons[label].firstMatch
      let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isSelected == true AND isEnabled == true"), object: button)
      wait(for: [ready], timeout: 15)
    }
    tap("Language and appearance")
    XCTAssertFalse(app.buttons["Email language, English"].exists)
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    wait(app.buttons["Kirjaudu"])
    app.terminate()
    app.activate()
    wait(app.buttons["Kirjaudu"], 30)
    tap("Kieli ja ulkoasu")
    selected("Tumma")
    selected("Suomi")
    capture("Visitor after restart")
    try auditProfile()
    tap("English")
    tap("Back")
    login("pref" + suffix)
    tap("Account")
    tap("Language and appearance")
    selected("Email language, English")
    selected("Dark")
    tap("Email language, Suomi")
    selected("Email language, Suomi")
    selected("English")
    checkpoint("saved")
    capture("English app Finnish mail")
    try auditProfile()
    app.terminate()
    app.activate()
    wait(app.staticTexts["@e2e-pref" + suffix], 30)
    tap("Account")
    tap("Language and appearance")
    selected("Email language, Suomi")
    selected("Dark")
    tap("Suomi")
    tap("Vaalea")
    selected("Sähköpostien kieli, Suomi")
    capture("Kieli ja ulkoasu")
    try auditProfile()
    tap("English")
    tap("Back")
    signOut()
    login("next" + suffix)
    tap("Account")
    tap("Language and appearance")
    selected("Light")
    selected("Email language, English")
    checkpoint("switched")
    capture("Second account")
    tap("System")
    tap("Back")
    signOut()
  }

  func testProfilePhoto() throws {
    prepare()
    let account = "profile" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(8))
    login(account)
    tap("Account")
    tap("Profile and settings")
    tap("edit-profile")
    let books = app.descendants(matching: .any).matching(identifier: "Books").firstMatch
    let mountain = app.descendants(matching: .any).matching(identifier: "Mountain lake").firstMatch
    wait(books)
    capture("Original")
    tap("choose-avatar")
    let sample = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Photo,")).firstMatch
    wait(sample, 8)
    sample.tap()
    let alt = app.textFields["avatar-description"]
    wait(alt)
    capture("Selected photo")
    tap("save-profile")
    wait(app.staticTexts["Briefly describe the image for people using screen readers."])
    alt.tap()
    enter("Mountain lake", into: alt)
    capture("Preview")
    app.swipeUp()
    let badge = app.switches["premium-badge"]
    wait(badge)
    XCTAssertTrue(badge.isEnabled)
    badge.tap()
    capture("Badge")
    checkpoint("preview")
    tap("save-profile")
    wait(mountain, 20)
    wait(app.buttons["edit-profile"])
    capture("Saved avatar")
    checkpoint("replaced")
    tap("Back")
    tap("Back")
    wait(app.buttons["Account"])
    capture("Header")
    selectTab("Browse")
    tap("People")
    let card = app.buttons["record-person-e2e-" + account]
    wait(card)
    XCTAssertTrue(card.label.contains("Premium"))
    capture("People badge")
    card.tap()
    wait(app.staticTexts["Premium"])
    wait(mountain)
    capture("Public avatar")
    tap("Back")
    tap("Account")
    tap("Profile and settings")
    tap("edit-profile")
    tap("reset-avatar")
    XCTAssertEqual(app.buttons["reset-avatar"].label, "Undo removal")
    tap("reset-avatar")
    wait(mountain)
    XCTAssertFalse(app.buttons["save-profile"].isEnabled)
    tap("reset-avatar")
    app.swipeUp()
    badge.tap()
    tap("save-profile")
    wait(app.buttons["edit-profile"])
    XCTAssertFalse(mountain.exists)
    checkpoint("removed")
    capture("Removed")
    tap("Back")
    tap("Back")
    signOut()
  }

  func testProfileChanges() throws {
    prepare()
    let account = "profile" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(8))
    login(account)
    tap("Account")
    tap("Profile and settings")
    tap("edit-profile")
    let name = app.textFields["profile-name"]
    let username = app.textFields["profile-username"]
    let about = app.textViews["profile-description"]
    wait(name)
    XCTAssertEqual(username.value as? String, "e2e-" + account)
    XCTAssertFalse(app.buttons["save-profile"].isEnabled)
    capture("Edit profile")
    try auditProfile()
    name.tap()
    enter("Aino", into: name)
    tap("Cancel")
    tap("Keep editing")
    XCUIDevice.shared.press(.home)
    sleep(1)
    app.activate()
    wait(name)
    XCTAssertEqual(name.value as? String, "Aino")
    tap("suggest-username")
    XCTAssertEqual(username.value as? String, account)
    checkpoint("draft")
    if !about.isHittable { app.swipeUp() }
    about.tap()
    enter("Books", into: about)
    capture("Keyboard")
    tap("save-profile")
    wait(app.staticTexts["@"+account], 20)
    wait(app.staticTexts["Books"])
    capture("Saved")
    checkpoint("saved")
    tap("Back")
    wait(app.buttons["Profile and settings"])
    wait(app.staticTexts["Aino"])
    wait(app.staticTexts["Books"])
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Profiili ja asetukset")
    tap("edit-profile")
    wait(name)
    capture("Profiili")
    try auditProfile()
    name.tap()
    name.typeText("x")
    checkpoint("change")
    tap("save-profile")
    wait(app.alerts.buttons["Lataa uusimmat"])
    capture("Changed elsewhere")
    app.alerts.buttons["Lataa uusimmat"].tap()
    let replaced = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "Salla"), object: name)
    wait(for: [replaced], timeout: 5)
    tap("Peruuta")
    tap("Takaisin")
    wait(app.buttons["Profiili ja asetukset"])
    wait(app.staticTexts["Salla"])
    XCTAssertFalse(app.staticTexts["Aino"].exists)
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    selectTab("Browse")
    tap("People")
    tap("record-person-" + account)
    wait(app.staticTexts["Salla"])
    wait(app.staticTexts["Books"])
    XCTAssertFalse(app.staticTexts["Email, " + account + "@example.test"].exists)
    capture("Public profile")
    tap("Back")
    selectTab("My lists")
    wait(app.staticTexts["@" + account])
    signOut()
  }

  func testDeletion() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    login("host" + String(run.prefix(8)))
    func reveal(_ item: XCUIElement) {
      wait(item, 18)
      for _ in 0..<7 {
        if item.isHittable { return }
        if item.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      XCTAssertTrue(item.isHittable, item.description)
    }
    func choose(_ id: String) {
      let button = app.buttons[id].firstMatch
      reveal(button)
      button.tap()
    }
    tap("Account")
    choose("account-help")
    reveal(app.buttons["info-privacy"])
    capture("Help and privacy")
    reveal(app.buttons["facebook"])
    tap("Back")
    choose("account-deletion")
    wait(app.buttons["reload-impact"].firstMatch,18)
    reveal(app.buttons["keep-account"].firstMatch)
    capture("Deletion review")
    choose("keep-account")
    checkpoint("kept")
    choose("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    choose("account-deletion")
    wait(app.buttons["reload-impact"].firstMatch,18)
    let keep = app.buttons["keep-account"].firstMatch
    reveal(keep)
    capture("Deletion in Finnish")
    let normal = keep.frame.height
    checkpoint("maximum")
    func waitForSize(_ expanded: Bool) {
      let deadline = Date(timeIntervalSinceNow: 10)
      while Date() < deadline {
        if keep.exists && (keep.frame.height > normal + 1) == expanded { return }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.2))
      }
      XCTFail("Text size did not update")
    }
    waitForSize(true)
    reveal(keep)
    capture("Deletion at maximum text")
    checkpoint("restore")
    waitForSize(false)
    choose("keep-account")
    choose("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    choose("account-deletion")
    wait(app.buttons["reload-impact"].firstMatch,18)
    reveal(app.buttons["keep-account"].firstMatch)
    checkpoint("changed")
    func submit() {
      let password = app.secureTextFields["delete-password"]
      reveal(password)
      password.tap()
      enter("Fixture-only-password!", into: password)
      let phrase = app.textFields["delete-text"]
      reveal(phrase)
      XCTAssertFalse(app.buttons["delete-permanently"].isEnabled)
      phrase.tap()
      enter("DELETE", into: phrase)
      choose("delete-permanently")
      let confirm = app.alerts.buttons["Permanently delete account"]
      wait(confirm)
      confirm.tap()
    }
    submit()
    let stale = app.staticTexts["Your account changed. Refresh and review the summary again."].firstMatch
    reveal(stale)
    capture("Changed impact")
    choose("reload-impact")
    reveal(app.staticTexts.matching(NSPredicate(format:"label CONTAINS 'Spring flowers'")).firstMatch)
    submit()
    wait(app.staticTexts["Your account has been deleted."].firstMatch, 30)
    XCTAssertFalse(app.buttons["account-deletion"].exists)
    checkpoint("deleted")
  }

  func testGroups() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    login("host" + String(run.prefix(8)))
    func reveal(_ item: XCUIElement) {
      wait(item, 18)
      for _ in 0..<7 {
        if item.isHittable { return }
        if item.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      XCTAssertTrue(item.isHittable, item.description)
    }
    func choose(_ id: String) {
      let button = app.buttons[id].firstMatch
      reveal(button)
      button.tap()
    }
    func confirm(_ label: String) {
      let button = app.alerts.buttons[label]
      wait(button)
      button.tap()
    }
    let member = "list" + String(run.prefix(8))
    choose("record-" + run)
    choose("record-book" + run)
    choose("reserve-together")
    let consent = app.switches["group-consent"]
    reveal(consent)
    XCTAssertFalse(app.buttons["start-group"].isEnabled)
    capture("Group consent")
    consent.tap()
    choose("start-group")
    choose("invite-group-member")
    let query = app.textFields["group-query"]
    reveal(query)
    capture("Group organizer")
    query.tap()
    query.typeText(member)
    choose("group-find")
    choose("group-person-" + member)
    choose("group-send")
    confirm("Send invitation")
    wait(app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'withdraw-'")).firstMatch,18)
    checkpoint("invited")
    choose("member-actions-e2e-" + member)
    reveal(app.buttons["transfer-" + member])
    capture("Group members")
    choose("transfer-" + member)
    confirm("Transfer coordination")
    reveal(app.buttons["leave-group"])
    checkpoint("transferred")
    choose("leave-group")
    confirm("Leave group")
    choose("group-invitation-" + run)
    let join = app.switches["join-consent"]
    reveal(join)
    XCTAssertFalse(app.buttons["join-group"].isEnabled)
    capture("Group invitation")
    join.tap()
    choose("join-group")
    confirm("Join group")
    reveal(app.buttons["leave-group"])
    capture("Group participant")
    checkpoint("joined")
    choose("leave-group")
    confirm("Leave group")
    wait(app.staticTexts["No reservations yet"],18)
    checkpoint("left")
    tap("Account")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Takaisin")
    // Returning from Account refreshes the current Reservations tab.
    choose("record-solo" + run)
    choose("convert-group")
    reveal(consent)
    XCTAssertFalse(app.buttons["start-group"].isEnabled)
    capture("Group conversion in Finnish")
    consent.tap()
    choose("start-group")
    reveal(app.buttons["invite-group-member"])
    checkpoint("converted")
    capture("Group organizer in Finnish")
    choose("cancel-group")
    confirm("Peru ryhmävaraus")
    wait(app.staticTexts["Ei vielä varauksia"], 18)
    checkpoint("canceled")
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    signOut()
  }

  func testGuests() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    login("host" + String(run.prefix(8)))
    func reveal(_ item: XCUIElement) {
      wait(item, 18)
      for _ in 0..<7 {
        if item.isHittable { return }
        if item.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      XCTAssertTrue(item.isHittable, item.description)
    }
    func choose(_ id: String) {
      let button = app.buttons[id].firstMatch
      reveal(button)
      button.tap()
    }
    choose("record-" + run)
    choose("share-access")
    choose("preview-card")
    reveal(app.buttons["export-card"])
    capture("Sharing card")
    choose("export-card")
    let sheet = app.descendants(matching: .any).matching(NSPredicate(format: "label IN %@", ["Save to Files", "Copy", "Save Image"])).firstMatch
    wait(sheet, 15)
    let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: sheet)
    wait(for: [ready], timeout: 6)
    let backdrop = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15))
    backdrop.tap()
    if !sheet.waitForNonExistence(timeout: 2) { backdrop.tap() }
    XCTAssertTrue(sheet.waitForNonExistence(timeout: 5))
    choose("list-access")
    choose("guest-links")
    let label = app.textFields["guest-label"]
    reveal(label)
    capture("Guest links")
    label.tap()
    enter("Family", into: label)
    let confirmation = app.switches["confirm-guest"]
    reveal(confirmation)
    confirmation.tap()
    choose("create-guest")
    // Do not capture the one-time address, copy it or send it elsewhere.
    let guestCopy = app.buttons["Copy link"]
    let guestShare = app.buttons["Share link"]
    reveal(guestShare)
    XCTAssertEqual(guestCopy.frame.width, guestShare.frame.width, accuracy: 1)
    XCTAssertEqual(guestCopy.frame.midY, guestShare.frame.midY, accuracy: 1)
    XCTAssertEqual(guestCopy.frame.height, guestShare.frame.height, accuracy: 1)
    choose("preview-guest")
    wait(app.staticTexts["Guest view · Read only"])
    XCTAssertFalse(app.buttons["share-access"].exists)
    XCTAssertFalse(app.buttons["Account"].exists)
    XCTAssertFalse(app.buttons["record-" + run].exists)
    let book = app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'record-'")).firstMatch
    reveal(book)
    capture("Guest list")
    book.tap()
    wait(app.staticTexts["A book"])
    XCTAssertFalse(app.buttons["reserve-wish"].exists)
    checkpoint("opened")
    wait(app.staticTexts["This item or link is unavailable. Ask for a new link if needed."], 22)
    capture("Guest access change")
    choose("Close guest view")
    choose("finish-guest")
    wait(app.alerts.buttons["Continue"])
    app.alerts.buttons["Continue"].tap()
    let revoke = app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'disable-guest-'")).firstMatch
    reveal(revoke)
    revoke.tap()
    wait(app.alerts.buttons["Revoke guest link"])
    app.alerts.buttons["Revoke guest link"].tap()
    wait(app.staticTexts["Revoked"])
    checkpoint("revoked")
    tap("Back")
    wait(app.buttons["guest-links"])
    tap("Back")
    wait(app.buttons["list-access"])
    tap("Back")
    wait(app.buttons["share-access"])
    tap("Account")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Takaisin")
    choose("share-access")
    wait(app.buttons["Esikatsele QR-korttia"])
    let copy = app.buttons["Kopioi linkki"]
    let share = app.buttons["Jaa linkki"]
    reveal(share)
    let preview = app.buttons["Esikatsele QR-korttia"]
    XCTAssertEqual(copy.frame.midY, share.frame.midY, accuracy: 1)
    XCTAssertEqual(copy.frame.width, share.frame.width, accuracy: 1)
    XCTAssertEqual(copy.frame.minX, preview.frame.minX, accuracy: 1)
    XCTAssertEqual(share.frame.maxX, preview.frame.maxX, accuracy: 1)
    XCTAssertEqual(copy.frame.height, preview.frame.height, accuracy: 1)
    XCTAssertEqual(share.frame.height, preview.frame.height, accuracy: 1)
    capture("Sharing in Finnish")
    let width = preview.frame.width
    func waitForShareWidth(_ expected: CGFloat) {
      let deadline = Date(timeIntervalSinceNow: 8)
      while Date() < deadline {
        if share.exists && abs(share.frame.width - expected) < 1 { return }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.2))
      }
      XCTAssertEqual(share.frame.width, expected, accuracy: 1)
    }
    let pairedWidth = share.frame.width
    checkpoint("maximum")
    waitForShareWidth(width)
    reveal(share)
    XCTAssertEqual(copy.frame.width, width, accuracy: 1)
    XCTAssertEqual(share.frame.width, width, accuracy: 1)
    XCTAssertGreaterThan(share.frame.minY, copy.frame.maxY)
    capture("Sharing at maximum text")
    checkpoint("restore")
    waitForShareWidth(pairedWidth)
    tap("Takaisin")
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    signOut()
  }

  func testSharing() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    let suffix = String(run.prefix(8))
    login("host" + suffix)
    checkpoint("wrongAccount")
    for host in [system, app] {
      let open = host.buttons["Open"].firstMatch
      if open.waitForExistence(timeout: 1) {
        open.tap()
        break
      }
    }
    wait(app.buttons["Switch account"])
    XCTAssertFalse(app.buttons["accept-invitation"].exists)
    XCTAssertFalse(app.staticTexts["Hidden party"].exists)
    capture("Wrong account")
    tap("Switch account")
    wait(app.alerts.buttons["Sign out"])
    app.alerts.buttons["Sign out"].tap()
    wait(app.buttons["Forget this link"])
    submitLogin("list" + suffix)
    declinePasswordSave()
    wait(app.buttons["accept-invitation"])
    checkpoint("reviewed")
    tap("Back")
    func reveal(_ item: XCUIElement) {
      wait(item)
      for _ in 0..<6 {
        if item.isHittable { return }
        if item.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      XCTAssertTrue(item.isHittable, item.description)
    }
    tap("invitation-" + run)
    wait(app.buttons["accept-invitation"])
    XCTAssertFalse(app.staticTexts["Hidden party"].exists)
    capture("Hidden invitation")
    tap("accept-invitation")
    wait(app.alerts.firstMatch)
    app.alerts.buttons.firstMatch.tap()
    checkpoint("joined")
    let toggle = app.switches["Include lists I’ve been given access to"]
    wait(toggle)
    if toggle.value as? String == "0" { toggle.tap() }
    tap("record-" + run)
    tap("share-access")
    wait(app.buttons["list-access"])
    capture("Share")
    tap("list-access")
    tap("manage-access")
    wait(app.switches["Reservations enabled"])
    capture("Visibility")
    tap("Cancel")
    let field = app.textFields["invite-email"]
    capture("List access")
    let options = app.buttons["member-actions-e2e-host" + suffix]
    reveal(options)
    options.tap()
    let block = app.buttons["block-member-e2e-host" + suffix]
    reveal(block)
    block.tap()
    let cancel = app.buttons["Cancel"].firstMatch
    reveal(cancel)
    cancel.tap()
    XCTAssertFalse(app.buttons["confirm-block"].exists)
    let add = app.buttons["invite-member"]
    reveal(add)
    add.tap()
    if app.buttons["Email"].waitForExistence(timeout: 1) { tap("Email") }
    reveal(field)
    field.tap()
    let email = "guest" + suffix + "@example.test"
    enter(email, into: field)
    let invite = app.buttons["send-invite"]
    reveal(invite)
    invite.tap()
    wait(app.alerts.buttons["Invite"])
    app.alerts.buttons["Invite"].tap()
    let pending = app.staticTexts[email].firstMatch
    reveal(pending)
    capture("Pending invitations")
    checkpoint("sent")
    let revoke = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'revoke-'")).firstMatch
    reveal(revoke)
    revoke.tap()
    wait(app.alerts.buttons["Cancel invitation"])
    app.alerts.buttons["Cancel invitation"].tap()
    wait(app.staticTexts["No pending invitations."])
    checkpoint("revoked")
    tap("Back")
    wait(app.buttons["list-access"])
    tap("Back")
    wait(app.buttons["share-access"])
    signOut()
  }

  func testFavorites() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    let suffix = String(run.prefix(8))
    login("list" + suffix)
    func choose(_ id: String) {
      let button = app.buttons[id].firstMatch
      wait(button)
      for _ in 0..<6 {
        if button.isHittable { break }
        if button.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      button.tap()
    }
    func heart(_ kind: String, _ save: Bool = true) {
      let button = app.buttons["favorite-" + kind].firstMatch
      choose("favorite-" + kind)
      let changed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", save ? "Remove from favorites" : "Add to favorites"), object: button)
      wait(for: [changed], timeout: 10)
    }
    let toggle = app.switches["Include lists I’ve been given access to"]
    wait(toggle)
    toggle.tap()
    choose("record-" + run)
    heart("list")
    choose("record-" + run)
    wait(app.staticTexts["Reserved by you"])
    heart("wish")
    capture("Saved reservation")
    choose("owner-e2e-host" + suffix)
    heart("person")
    selectTab("Favorites")
    wait(app.buttons["record-" + run])
    tap("People")
    wait(app.buttons["record-person-e2e-host" + suffix])
    tap("Wishes")
    wait(app.buttons["record-" + run])
    checkpoint("saved")
    capture("Favorites with reservation")
    try auditProfile()
    choose("record-" + run)
    wait(app.staticTexts["Reserved by you"])
    heart("wish", false)
    tap("Back")
    wait(app.staticTexts["Nothing saved here yet."])
    checkpoint("removed")
    selectTab("Reservations")
    choose("release-" + run)
    tap("confirm-release")
    wait(app.staticTexts["No reservations yet"])
    checkpoint("released")
    selectTab("Favorites")
    tap("Lists")
    choose("record-" + run)
    choose("record-" + run)
    wait(app.staticTexts["Reserved"])
    XCTAssertFalse(app.buttons["cancel-reservation"].exists)
    choose("revoke-reservation")
    wait(app.buttons["confirm-revoke"])
    capture("Revoke review")
    try auditProfile()
    tap("Cancel")
    choose("revoke-reservation")
    tap("confirm-revoke")
    wait(app.staticTexts["Available"])
    checkpoint("revoked")
    signOut()
  }

  func testWishManagement() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    login("list" + String(run.prefix(8)))
    let toggle = app.switches["Include lists I’ve been given access to"]
    wait(toggle)
    toggle.tap()
    func choose(_ id: String) {
      let button = app.buttons[id].firstMatch
      wait(button)
      for _ in 0..<6 {
        if button.isHittable { break }
        if button.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      button.tap()
    }
    choose("record-" + run)
    choose("sort-wishes")
    let reserved = app.switches["reserved-filter"]
    wait(reserved)
    reserved.tap()
    wait(app.buttons["record-" + run])
    capture("Reserved wishes")
    choose("record-" + run)
    choose("edit-wish")
    let title = app.textFields["edit-title"]
    wait(title)
    XCTAssertEqual(title.value as? String, "A picnic")
    capture("Edit wish")
    try auditProfile()
    title.tap()
    enter(" day", into: title)
    tap("save-wish")
    wait(app.staticTexts["A picnic day"])
    checkpoint("edited")
    choose("edit-wish")
    wait(title)
    choose("choose-wish-photo")
    let sample = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Photo,")).firstMatch
    wait(sample, 10)
    #if LARGE_PHOTO
    // Imported photos may have a different accessibility prefix from Apple's samples.
    let tiles = app.descendants(matching: .any).allElementsBoundByAccessibilityElement.filter {
      let rect = $0.frame
      return rect.width >= 80 && rect.width < app.frame.width / 2 &&
        abs(rect.width - rect.height) <= 2 && rect.minY > 0 && rect.minY < app.frame.height
    }
    let newest = try XCTUnwrap(tiles.min {
      ($0.frame.minY, $0.frame.minX) < ($1.frame.minY, $1.frame.minX)
    })
    newest.tap()
    #else
    sample.tap()
    #endif
    wait(app.staticTexts["Selected photo"])
    tap("save-wish")
    wait(app.buttons["edit-wish"], 20)
    checkpoint("photo")
    choose("edit-wish")
    choose("Remove photo")
    choose("Undo removal")
    tap("Cancel")
    choose("edit-wish")
    choose("Remove photo")
    tap("save-wish")
    wait(app.buttons["edit-wish"])
    checkpoint("removed")
    tap("Account")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Takaisin")
    choose("edit-wish")
    wait(title)
    capture("Edit wish in Finnish")
    try auditProfile()
    choose("Tärkeys 2/5")
    let first = app.buttons["Tärkeys 1/5"].firstMatch
    let last = app.buttons["Tärkeys 5/5"].firstMatch
    wait(first)
    wait(last)
    XCTAssertEqual(first.frame.midY, last.frame.midY, accuracy: 1)
    XCTAssertGreaterThanOrEqual(last.frame.width, 44)
    capture("Finnish priority")
    choose("Ei tärkeysastetta")
    tap("Peruuta")
    tap("Takaisin")
    choose("sort-wishes")
    let oldest = app.buttons["Vanhimmat"].firstMatch
    let priority = app.buttons["Tärkeys"].firstMatch
    wait(oldest)
    wait(priority)
    XCTAssertLessThanOrEqual(oldest.frame.maxY, priority.frame.minY)
    XCTAssertLessThanOrEqual(oldest.frame.height, 45)
    capture("Finnish wish sorting")
    choose("sort-wishes")
    choose("record-" + run)
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    choose("move-wish")
    wait(app.staticTexts["End the reservation before moving this wish."])
    tap("Cancel")
    choose("fulfill-wish")
    tap("confirm-wish")
    wait(app.buttons["edit-wish"])
    checkpoint("fulfilled")
    tap("Back")
    choose("sort-wishes")
    wait(reserved)
    reserved.tap()
    choose("fulfilled-wishes")
    choose("record-" + run)
    choose("fulfill-wish")
    tap("confirm-wish")
    wait(app.buttons["edit-wish"])
    checkpoint("reopened")
    choose("copy-wish")
    let destination = "destination-d" + run
    wait(app.switches[destination])
    app.switches[destination].tap()
    capture("Copy wish")
    tap("confirm-wish")
    wait(app.alerts.buttons["Copy wish"])
    app.alerts.buttons["Copy wish"].tap()
    wait(app.buttons["edit-wish"])
    checkpoint("copied")
    choose("move-wish")
    choose(destination)
    tap("confirm-wish")
    wait(app.alerts.buttons["Move wish"])
    app.alerts.buttons["Move wish"].tap()
    wait(app.buttons["edit-wish"])
    checkpoint("moved")
    choose("delete-wish")
    wait(app.buttons["confirm-wish"])
    tap("Cancel")
    choose("delete-wish")
    tap("confirm-wish")
    wait(app.buttons["list-settings"])
    checkpoint("deleted")
    signOut()
  }

  func testListManagement() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    login("list" + String(run.prefix(8)))
    func reveal(_ item: XCUIElement) {
      wait(item)
      for _ in 0..<7 {
        if item.isHittable { return }
        if item.frame.midY < app.frame.midY { app.swipeDown() } else { app.swipeUp() }
      }
      XCTAssertTrue(item.isHittable, item.description)
    }
    let toggle = app.switches["Include lists I’ve been given access to"]
    wait(toggle)
    toggle.tap()
    tap("record-" + run)
    tap("list-settings")
    let title = app.textFields["settings-title"]
    wait(title)
    capture("List settings")
    checkpoint("maximum")
    wait(title)
    capture("List settings at maximum text")
    XCTAssertEqual(title.value as? String, "Spring")
    checkpoint("restore")
    wait(title)
    let enabled = app.switches["Reservations enabled"]
    reveal(enabled)
    enabled.tap()
    tap("save-settings")
    wait(app.buttons["confirm-settings"])
    tap("Cancel")
    checkpoint("canceled")
    tap("save-settings")
    tap("confirm-settings")
    wait(app.buttons["list-settings"])
    checkpoint("paused")
    tap("list-settings")
    wait(title)
    reveal(enabled)
    enabled.tap()
    tap("save-settings")
    wait(app.buttons["list-settings"])
    tap("list-settings")
    wait(title)
    tap("Hidden")
    tap("save-settings")
    wait(app.staticTexts["A picnic"])
    capture("Hide review")
    checkpoint("reserved")
    tap("confirm-settings")
    wait(app.alerts.firstMatch)
    app.alerts.buttons.firstMatch.tap()
    tap("save-settings")
    wait(app.staticTexts["A book"])
    tap("confirm-settings")
    wait(app.buttons["list-settings"])
    checkpoint("hidden")
    tap("share-access")
    wait(app.staticTexts["Change visibility before sharing this list."])
    XCTAssertFalse(app.buttons["Copy link"].exists)
    XCTAssertFalse(app.buttons["Share…"].exists)
    tap("Back")
    tap("record-" + run)
    wait(app.staticTexts["A picnic"])
    XCTAssertFalse(app.buttons["Share wish"].exists)
    tap("Back")
    tap("list-settings")
    wait(title)
    tap("Invited people")
    let theme = app.buttons["Botanical"]
    reveal(theme)
    theme.tap()
    capture("Theme choices")
    let chooseCover = app.buttons["choose-cover"]
    reveal(chooseCover)
    chooseCover.tap()
    let sample = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Photo,")).firstMatch
    wait(sample, 10)
    sample.tap()
    let alt = app.textFields["cover-description"]
    reveal(alt)
    alt.tap()
    enter("Holiday", into: alt)
    tap("save-settings")
    tap("confirm-settings")
    wait(app.buttons["list-settings"], 20)
    checkpoint("cover")
    capture("Saved cover")
    tap("list-settings")
    wait(title)
    let remove = app.buttons["remove-cover"]
    reveal(remove)
    remove.tap()
    tap("save-settings")
    wait(app.buttons["list-settings"])
    checkpoint("removed")
    tap("list-settings")
    wait(title)
    let delete = app.buttons["delete-list"]
    reveal(delete)
    delete.tap()
    wait(app.alerts.buttons["Cancel"])
    app.alerts.buttons["Cancel"].tap()
    checkpoint("kept")
    delete.tap()
    wait(app.alerts.buttons["Delete list"])
    app.alerts.buttons["Delete list"].tap()
    wait(app.buttons["create-list"])
    checkpoint("deleted")
    signOut()
  }

  func testListSettings() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    login("list" + String(run.prefix(8)))
    let toggle = app.switches["Include lists I’ve been given access to"]
    wait(toggle)
    toggle.tap()
    tap("record-" + run)
    wait(app.descendants(matching: .any)["1\u{00a0}available, 1\u{00a0}reserved"].firstMatch)
    tap("list-settings")
    let title = app.textFields["settings-title"]
    let notes = app.textViews["settings-description"]
    wait(title)
    capture("Settings in English")
    try auditProfile()
    XCTAssertEqual(notes.value as? String, "Tea")
    notes.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.18)).tap()
    for _ in 0..<3 { notes.typeText(XCUIKeyboardKey.delete.rawValue) }
    XCTAssertEqual(title.value as? String, "Spring")
    title.tap()
    enter(" day", into: title)
    tap("Cancel")
    wait(app.alerts.buttons["Keep editing"])
    app.alerts.buttons["Keep editing"].tap()
    XCUIDevice.shared.press(.home)
    sleep(1)
    app.activate()
    wait(title)
    XCTAssertEqual(title.value as? String, "Spring day")
    tap("save-settings")
    wait(app.staticTexts["Spring day"])
    checkpoint("saved")

    tap("list-settings")
    wait(notes)
    notes.tap()
    enter("Coffee", into: notes)
    checkpoint("desktop")
    tap("save-settings")
    wait(app.staticTexts["This list has changed"])
    tap("Keep my edits")
    XCTAssertEqual(title.value as? String, "Autumn")
    tap("save-settings")
    wait(app.staticTexts["Coffee"])
    checkpoint("merged")

    tap("Account")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Takaisin")
    wait(app.staticTexts["Vapaana\u{00a0}2"])
    tap("Takaisin")
    wait(app.buttons["record-" + run])
    capture("Shared list totals in Finnish")
    tap("record-" + run)
    tap("list-settings")
    wait(app.staticTexts["Listan asetukset"])
    wait(notes)
    capture("Settings in Finnish")
    try auditProfile()
    XCTAssertEqual(notes.value as? String, "Coffee")
    tap("Peruuta")
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    tap("list-settings")
    wait(notes)
    notes.tap()
    enter("!", into: notes)
    checkpoint("demote")
    tap("save-settings")
    wait(app.alerts["You can no longer edit this list."])
    app.alerts.buttons.firstMatch.tap()
    wait(app.staticTexts["Autumn"])
    XCTAssertFalse(app.buttons["list-settings"].exists)
    checkpoint("denied")
    signOut()
  }

  func testLeaveList() {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    login("exit" + String(run.prefix(8)))
    let toggle = app.switches["Include lists I’ve been given access to"]
    wait(toggle)
    toggle.tap()
    wait(app.staticTexts["Hidden list"])
    XCTAssertFalse(app.buttons["record-" + run].exists)
    tap("Leave list")
    wait(app.alerts.buttons["Leave"])
    checkpoint("publish")
    app.alerts.buttons["Leave"].tap()
    wait(app.alerts["Check My lists"])
    app.alerts.buttons.firstMatch.tap()
    tap("record-" + run)
    tap("Leave list")
    wait(app.alerts.buttons["Cancel"])
    app.alerts.buttons["Cancel"].tap()
    checkpoint("canceled")
    tap("Leave list")
    wait(app.alerts.buttons["Leave"])
    app.alerts.buttons["Leave"].tap()
    wait(app.staticTexts["No shared lists yet."])
    checkpoint("left")
    tap("Account")
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    tap("Takaisin")
    wait(app.staticTexts["Piilotettu lista"])
    tap("Poistu listalta")
    wait(app.alerts.buttons["Poistu"])
    app.alerts.buttons["Poistu"].tap()
    wait(app.staticTexts["Ei vielä jaettuja listoja."])
    checkpoint("hidden")
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    signOut()
  }

  func testPosting() {
    prepare()
    login("owner")
    tap("create-list")
    wait(app.buttons["accept-rules"], 15)
    tap("cancel-rules")
    wait(app.buttons["create-list"])
    checkpoint("canceled")
    tap("create-list")
    wait(app.buttons["accept-rules"])
    tap("accept-rules")
    wait(app.textFields["edit-title"], 15)
    checkpoint("accepted")
    tap("Cancel")
    wait(app.buttons["create-list"])
    signOut()
  }

  func testBlocks() {
    prepare()
    login("owner")
    let name = "block-" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(8))
    selectTab("Browse")
    tap("People")
    tap("record-person-" + name)
    tap("report-options")
    tap("block-account")
    wait(app.staticTexts["Block @" + name])
    tap("Cancel")
    tap("block-account")
    tap("confirm-block")
    wait(app.staticTexts["Account blocked. You can unblock it in Account."])
    tap("close-block")
    wait(app.buttons["How Wishlist works"])
    XCTAssertFalse(app.buttons["record-person-" + name].exists)
    checkpoint("desktop")
    tap("Account")
    tap("blocked-accounts")
    tap("unblock-" + name)
    tap("confirm-block")
    wait(app.staticTexts["Block removed."])
    tap("close-block")
    wait(app.staticTexts["You haven’t blocked anyone."])
    checkpoint("removed")
    tap("Back")
    selectTab("Browse")
    tap("record-person-" + name)
    wait(app.buttons["report-options"])
    checkpoint("hideOpenProfile")
    app.scrollViews.firstMatch.swipeDown()
    wait(app.staticTexts["This item is no longer available to you."])
    signOut()
  }

  func testReports() {
    prepare()
    login("owner")
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    let list = "record-review-" + run
    selectTab("Browse")
    tap(list)
    tap("report-options")
    wait(app.buttons["send-report"])
    XCTAssertFalse(app.buttons["send-report"].isEnabled)
    tap("report-spam")
    capture("Report list")
    tap("Cancel")
    wait(app.alerts.buttons["Keep editing"])
    app.alerts.buttons["Keep editing"].tap()
    XCTAssertTrue(app.buttons["send-report"].isEnabled)
    tap("send-report")
    wait(app.staticTexts["Report received. Wishlist support will review it."])
    tap("Close")
    checkpoint("same")
    tap("Back")
    tap("People")
    tap("record-person-review-" + String(run.prefix(8)))
    tap("report-options")
    tap("report-profile")
    tap("Cancel")
    tap("Back")
    tap("Wishes")
    tap(list + "-wish")
    tap("report-options")
    tap("report-privacy")
    checkpoint("restrict")
    tap("send-report")
    wait(app.staticTexts["This item is unavailable or you no longer have access."])
    tap("Close")
    wait(app.staticTexts["This item is no longer available to you."])
    signOut()
  }

  func testCategorySwitches() {
    prepare()
    login("owner")
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    let list = "record-shelf-" + run
    let person = "record-person-reader-" + String(run.prefix(8))
    tap("Account")
    tap("Language and appearance")
    tap("Suomi")
    checkpoint("ready")
    for tab in ["Selaa", "Suosikit"] {
      selectTab(tab)
      wait(app.buttons[list])
      let search = app.textFields["collection-search"]
      let segment = app.buttons["Listat"]
      let searchY = search.frame.minY
      let segmentY = segment.frame.minY
      // Confirm the automatic Favorites choice, then reselect it.
      for _ in 0..<2 {
        segment.tap()
        wait(app.buttons[list])
        XCTAssertTrue(segment.isSelected)
      }
      for (category, field, record) in [
        ("Toiveet", "Hae toiveita", list + "-1"),
        ("Ihmiset", "Hae ihmisiä", person),
        ("Listat", "Hae listoja", list),
        ("Ihmiset", "Hae ihmisiä", person),
        ("Toiveet", "Hae toiveita", list + "-1"),
        ("Listat", "Hae listoja", list)
      ] {
        tap(category)
        wait(app.buttons[record])
        XCTAssertTrue(app.buttons[category].isSelected)
        XCTAssertEqual(search.label, field)
        XCTAssertEqual(search.frame.minY, searchY, accuracy: 1)
        XCTAssertEqual(segment.frame.minY, segmentY, accuracy: 1)
        XCTAssertFalse(app.activityIndicators.firstMatch.exists)
      }
    }
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("Back")
    signOut()
  }

  func testCategories() throws {
    prepare()
    login("owner")
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    let list = "record-shelf-" + run
    let person = "record-person-reader-" + String(run.prefix(8))
    for fi in [false, true] {
      for dark in [false, true] {
        let name = (fi ? "fi" : "en") + (dark ? "-dark" : "-light")
        let switching = fi && !dark
        tap(fi && !switching ? "Tili" : "Account")
        tap(fi && !switching ? "Kieli ja ulkoasu" : "Language and appearance")
        if switching { tap("Suomi") }
        tap(fi ? (dark ? "Tumma" : "Vaalea") : (dark ? "Dark" : "Light"))
        tap(fi ? "Takaisin" : "Back")
        tap(fi ? "Takaisin" : "Back")
        for large in [false, true] {
          if large {
            checkpoint(name + "-large")
            tap(fi ? "Wishlist · Etusivu" : "Wishlist · Home")
            wait(app.buttons["home-lists"])
            capture(name + "-home")
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.6, dy: 0.82))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.6, dy: 0.21))
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.3)
            capture(name + "-intro")
            tap(fi ? "Takaisin" : "Back")
          }
          for saved in [false, true] {
            let tab = saved ? (fi ? "Suosikit" : "Favorites") : (fi ? "Selaa" : "Browse")
            selectTab(tab)
            let prefix = name + (large ? "-large" : "-standard") + (saved ? "-saved-" : "-browse-")
            for (category, field, record, key) in [
              (fi ? "Listat" : "Lists", fi ? "Hae listoja" : "Search lists", list, "lists"),
              (fi ? "Toiveet" : "Wishes", fi ? "Hae toiveita" : "Search wishes", list + "-1", "wishes"),
              (fi ? "Ihmiset" : "People", fi ? "Hae ihmisiä" : "Search people", person, "people")
            ] {
              tap(category)
              let card = app.buttons[record]
              wait(card)
              XCTAssertTrue(app.buttons[tab].firstMatch.isSelected)
              XCTAssertTrue(app.buttons[category].isSelected)
              XCTAssertEqual(app.textFields["collection-search"].label, field)
              XCTAssertFalse(app.activityIndicators.firstMatch.exists)
              XCTAssertFalse(card.label.isEmpty)
              if key == "wishes" {
                XCTAssertTrue(card.label.contains(fi ? "Tärkeys 2/5" : "Priority 2 of 5"))
              }
              if saved {
                XCTAssertEqual(app.buttons[category].value as? String, key == "wishes" ? "2" : "1")
              }
              capture(prefix + key)
              try app.performAccessibilityAudit()
            }
          }
        }
        checkpoint(name + "-restore")
      }
    }
    tap("Tili")
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("Back")
    signOut()
  }

  func testSearch() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    let owner = "reader-" + String(run.prefix(8))
    let list = "record-shelf-" + run
    let first = list + "-0"
    let search = app.textFields["collection-search"]
    func swipeTo(_ button: XCUIElement) {
      wait(button)
      for _ in 0..<12 where !button.isHittable { app.swipeUp() }
      XCTAssertTrue(button.isHittable)
    }
    login("owner")
    selectTab("Browse")
    wait(app.buttons[list])
    capture("Browse search")
    search.tap()
    enter("shelf", into: search)
    wait(app.buttons[list])
    XCTAssertTrue(app.keyboards.firstMatch.exists)
    XCTAssertEqual(search.value as? String, "shelf")
    tap("collection-filters")
    wait(app.textFields["find-owner"])
    capture("Filters")
    app.textFields["find-owner"].tap()
    enter("aino", into: app.textFields["find-owner"])
    tap("filter-owner-" + owner)
    tap("apply-filters")
    wait(app.buttons[list])
    tap("Wishes")
    wait(app.buttons[list + "-9"])
    XCTAssertFalse(app.buttons[first].exists)
    XCTAssertEqual(search.value as? String, "shelf")
    tap("collection-filters")
    capture("Wish filters")
    tap("Price ↑")
    wait(app.staticTexts["Choose a currency to filter or sort by price."])
    swipeTo(app.buttons["EUR"])
    tap("EUR")
    capture("Price order")
    tap("apply-filters")
    wait(app.buttons[first])
    capture("Filtered wishes")
    tap("Remove filter, @" + owner)
    wait(app.buttons[first])
    XCTAssertEqual(search.value as? String, "shelf")
    tap(first)
    wait(app.staticTexts["Book of maps"])
    tap("Back")
    wait(app.buttons[first])
    XCTAssertEqual(search.value as? String, "shelf")
    selectTab("Favorites")
    wait(app.buttons[list])
    capture("Favorite lists")
    tap("People")
    wait(app.buttons["record-person-" + owner])
    capture("Favorite people")
    tap("Wishes")
    wait(app.buttons[list + "-24"])
    swipeTo(app.buttons["choose-page"])
    tap("choose-page")
    wait(app.textFields["page-number"])
    app.textFields["page-number"].typeText("2")
    tap("Go")
    wait(app.buttons[first])
    capture("Favorites page two")
    search.tap()
    enter("maps", into: search)
    wait(app.buttons[first])
    XCTAssertTrue(app.keyboards.firstMatch.exists)
    XCTAssertFalse(app.buttons["choose-page"].exists)
    tap(first)
    wait(app.staticTexts["Book of maps"])
    tap("Back")
    wait(app.buttons[first])
    XCTAssertEqual(search.value as? String, "maps")
    XCUIDevice.shared.press(.home)
    checkpoint("restrict")
    app.activate()
    wait(app.staticTexts["No matches."])
    XCTAssertTrue(app.buttons["Wishes"].isSelected)
    XCTAssertFalse(app.buttons[first].exists)
    capture("Lost access")
    tap("Show all")
    wait(app.staticTexts["Nothing saved here yet."])
    signOut()
  }

  func testDiscovery() throws {
    prepare()
    let run = URL(string: "CHECK_URL")!.lastPathComponent
    let owner = "e2e-reader-" + String(run.prefix(8))
    let garden = "garden-" + run
    let pick = "pick-e2e-ideas-experience"
    let unavailable = app.staticTexts["This item is no longer available to you."]
    tap("Language and appearance")
    tap("Dark")
    tap("Suomi")
    tap("Takaisin")
    wait(app.buttons[pick])
    app.swipeUp()
    capture("Home picks")
    tap(pick)
    wait(app.staticTexts["Lapsille"])
    wait(app.buttons["record-e2e-ideas-experience-wish-0"])
    capture("Finnish pick")
    tap("record-e2e-ideas-experience-wish-0")
    wait(app.buttons["Avaa lista · Lapsille"])
    XCTAssertFalse(app.buttons["Kirjaudu sisään varataksesi"].exists)
    XCTAssertFalse(app.buttons["reserve-wish"].exists)
    tap("Avaa lista · Lapsille")
    tap("Takaisin")
    wait(app.buttons[pick])
    XCTAssertTrue(app.buttons[pick].isHittable)
    tap("Kieli ja ulkoasu")
    tap("English")
    tap("System")
    tap("Back")
    tap("All lists")
    wait(app.buttons[pick])
    wait(app.buttons["record-" + garden])
    capture("Browse picks")
    tap("record-" + garden)
    wait(app.buttons["owner-" + owner])
    capture("Public list")
    tap("owner-" + owner)
    wait(app.staticTexts["I love growing flowers and sharing books."])
    capture("Public profile")
    tap("View owner’s wishes")
    wait(app.buttons["record-" + garden + "-wish-0"])
    XCTAssertFalse(app.buttons[pick].exists)
    XCTAssertFalse(app.buttons["record-e2e-mobile-books"].exists)
    capture("Owner wishes")
    tap("record-" + garden + "-wish-0")
    wait(app.buttons["owner-" + owner])
    capture("Wish byline")
    tap("owner-" + owner)
    tap("record-" + garden)
    tap("owner-" + owner)
    wait(app.staticTexts["Aino Lehtinen"])
    tap("Back")
    wait(app.staticTexts["Tulips for the kitchen"])
    tap("Back")
    tap("Back")
    tap("Back")
    tap("Back")
    tap("People")
    tap("record-person-" + owner)
    wait(app.staticTexts["Aino Lehtinen"])
    XCUIDevice.shared.press(.home)
    checkpoint("hideOwner")
    app.activate()
    wait(unavailable)
    XCTAssertFalse(app.staticTexts["Aino Lehtinen"].exists)
    XCTAssertFalse(app.buttons["record-" + garden].exists)
    XCTAssertFalse(app.descendants(matching: .any).matching(identifier: "Flower study").firstMatch.exists)
    capture("Withdrawn profile")
    tap("Back")
    wait(app.buttons["record-person-e2e-owner"])
    XCTAssertFalse(app.buttons["record-person-" + owner].exists)
    tap("Lists")
    wait(app.buttons[pick])
    checkpoint("hidePicks")
    tap(pick)
    wait(unavailable)
    XCTAssertFalse(app.staticTexts["For Kids"].exists)
    tap("Back")
    wait(app.buttons["record-e2e-mobile-weekend"])
    XCTAssertFalse(app.buttons[pick].exists)
    tap("Back")
    wait(app.buttons["Create a free account"])
    app.swipeUp()
    wait(app.staticTexts["Wishes for a day off"])
    XCTAssertFalse(app.staticTexts["Picked by Wishlist"].exists)
  }

  func testVerificationEntry() throws {
    prepare()
    checkpoint("create")
    tap("Sign in")
    submitLogin("verify" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(8)))
    wait(app.textFields["Verification code"])
    declinePasswordSave()
    tap("Back")
    wait(app.buttons["Verify email"])
    XCTAssertFalse(app.buttons["Favorites"].exists)
    capture("Unverified")
    tap("Browse wishlists")
    tap("Wishes")
    tap("record-e2e-mobile-books")
    tap("Verify email to reserve")
    let field = app.textFields["Verification code"]
    wait(field)
    field.tap()
    enter("ABCDEFGH", into: field)
    tap("Verify email")
    wait(app.buttons["reserve-wish"], 24)
    wait(app.staticTexts["A second-hand book"])
    wait(app.staticTexts["Available"])
    signOut()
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
    checkpoint("copiedList")
    tap("Takaisin")
    wait(app.buttons["Sign in"])
    tap("Sign in")
    let draft = app.textFields["Email"]
    wait(draft)
    draft.tap()
    wait(app.keyboards.firstMatch, 4)
    enter("draft", into: draft)
    tap("Suomi")
    wait(app.textFields["Sähköposti"])
    XCTAssertEqual(app.textFields["Sähköposti"].value as? String, "draft")
    tap("English")
    XCTAssertEqual(draft.value as? String, "draft")
    tap("Back")
    follow("private")
    wait(app.staticTexts["This item is no longer available to you."])
    XCTAssertFalse(app.staticTexts["Private wish"].exists)
    follow("wish")
    wait(app.staticTexts["A second-hand book"])
    XCTAssertFalse(app.buttons["reserve-wish"].exists)
    copyWishLink()
    checkpoint("copiedWish")
    tap("Share wish")
    // Sharing actions may appear as cells or buttons. Never select one.
    let shareAction = app.descendants(matching: .any).matching(
      NSPredicate(format: "label IN %@", ["Copy", "Open in Safari", "127.0.0.1"])
    ).firstMatch
    wait(shareAction, 6)
    // The title can appear while iOS is still animating the share sheet.
    // Wait for a usable action, then dismiss only by tapping the backdrop.
    let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: shareAction)
    wait(for: [ready], timeout: 6)
    let backdrop = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15))
    backdrop.tap()
    if !shareAction.waitForNonExistence(timeout: 2) { backdrop.tap() }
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
    tap("confirm-reservation")
    wait(app.staticTexts["Reserved by you"], 25)
    tap("cancel-reservation")
    tap("confirm-release")
    wait(app.staticTexts["Available"])
    follow("mine")
    wait(app.staticTexts["Tulips"])
    wait(app.staticTexts["Reserved by you"])
    follow("privateCopy")
    wait(app.staticTexts["Private wish"])
    copyWishLink()
    checkpoint("copiedPrivate")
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
  func testOwnerCreate() throws { try ownerRoundTrip(daily: false) }
  func testOwnerDaily() throws { try ownerRoundTrip(daily: true) }

  #if CHECK_SHARING
  private func openShareItem(_ host: XCUIApplication, photo: Bool) {
    host.launchArguments = photo ? ["photo"] : []
    host.launch()
    let open = host.buttons["Share test item"]
    wait(open)
    open.tap()
    let extensionItem = host.descendants(matching: .any).matching(NSPredicate(format: "label == 'Owner Rehearsal'")).firstMatch
    let more = host.descendants(matching: .any).matching(NSPredicate(format: "label == 'More'")).firstMatch
    if !extensionItem.waitForExistence(timeout: 3) || !extensionItem.isHittable {
      wait(more)
      more.tap()
    }
    wait(extensionItem)
    // The full-height system sheet can move its app row after the photo preview loads.
    let cell = host.cells["Owner Rehearsal"].firstMatch
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.75))
    (cell.exists ? cell : extensionItem).tap()
  }

  private func shareIdea(photo: Bool) {
    let host = XCUIApplication()
    openShareItem(host, photo: photo)
    let save = host.buttons["Save draft"]
    wait(save)
    let preview = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    preview.name = photo ? "Share photo" : "Share link"
    preview.lifetime = .keepAlways
    add(preview)
    save.tap()
    let done = host.buttons["Done"].firstMatch
    wait(done)
    done.tap()
    if !photo {
      // A second share must leave the original link intact for the editor.
      host.terminate()
      openShareItem(host, photo: true)
      wait(host.staticTexts["You already have a draft"])
      wait(host.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Open Owner Rehearsal'")).firstMatch)
      XCTAssertFalse(save.exists)
      let close = host.buttons["Close"].firstMatch
      wait(close)
      let guidance = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      guidance.name = "Draft already waiting"
      guidance.lifetime = .keepAlways
      add(guidance)
      if !close.isHittable { host.swipeUp() }
      close.tap()
    }
    app.activate()
    wait(app.staticTexts["Finish your wish"])
    wait(app.staticTexts["Choose a list"])
    if !photo { wait(app.staticTexts["shop.invalid"]) }
    let destination = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reading nook,'")).firstMatch
    wait(destination)
    let create = app.buttons["Create a new list"]
    let discardAction = app.buttons["Discard draft"]
    wait(create)
    wait(discardAction)
    XCTAssertTrue(destination.isHittable)
    XCTAssertGreaterThanOrEqual(destination.frame.height, 44)
    XCTAssertLessThanOrEqual(destination.frame.maxY, create.frame.minY)
    XCTAssertTrue(destination.label.contains("Public"))
    XCTAssertTrue(create.isHittable && discardAction.isHittable)
    XCTAssertGreaterThanOrEqual(create.frame.height, 44)
    XCTAssertGreaterThanOrEqual(discardAction.frame.height, 44)
    if app.frame.width >= 390 {
      XCTAssertEqual(create.frame.midY, discardAction.frame.midY, accuracy: 1)
      XCTAssertLessThan(create.frame.maxX, discardAction.frame.minX)
    }
    capture("Choose a destination")
    destination.tap()
    wait(app.staticTexts["Anyone can see this wish."])
    if photo {
      wait(app.staticTexts["Selected photo"])
      capture("Review imported photo")
    } else {
      let link = app.textFields.matching(NSPredicate(format: "value == 'https://www.shop.invalid/blue-cup?size=m'")).firstMatch
      wait(link)
      capture("Review imported URL")
    }
    if !photo {
      let title = app.textFields["edit-title"]
      wait(title)
      title.tap()
      enter("Blue cup", into: title)
      tap("save-wish")
      wait(app.staticTexts["Blue cup"], 20)
      selectTab("My lists")
      wait(app.buttons["create-list"])
      XCTAssertFalse(app.buttons["Finish shared draft"].exists)
      host.terminate()
      return
    }
    tap("Cancel")
    tap("Finish shared draft")
    wait(app.staticTexts["Finish your wish"])
    tap("Discard draft")
    let discard = app.alerts.buttons["Discard draft"]
    wait(discard)
    discard.tap()
    XCTAssertTrue(app.staticTexts["Finish your wish"].waitForNonExistence(timeout: 5))
    host.terminate()
  }
  #endif

  private func checkShortcutRows(_ identifiers: [String]) {
    let rows = identifiers.map { app.buttons[$0].firstMatch }
    for row in rows {
      wait(row)
      XCTAssertTrue(row.isHittable)
      XCTAssertGreaterThanOrEqual(row.frame.height, 44)
      XCTAssertGreaterThanOrEqual(row.frame.width, 44)
    }
    for (above, below) in zip(rows, rows.dropFirst()) {
      XCTAssertEqual(above.frame.minX, below.frame.minX, accuracy: 1)
      XCTAssertEqual(above.frame.maxX, below.frame.maxX, accuracy: 1)
      XCTAssertEqual(above.frame.maxY, below.frame.minY, accuracy: 1)
    }
    // Only the home indicator clearance should follow the final tap target.
    if let last = rows.last {
      XCTAssertLessThanOrEqual(app.frame.maxY - last.frame.maxY, 44)
    }
  }

  private func checkCardShortcuts(_ kind: String, saved: Bool) {
    let favorite = app.buttons["favorite-" + kind].firstMatch
    let share = app.buttons["quick-share-" + kind].firstMatch
    checkShortcutRows(["favorite-" + kind, "quick-share-" + kind])
    let close = app.buttons["sheet-close"].firstMatch
    wait(close)
    XCTAssertTrue(close.isHittable)
    XCTAssertGreaterThanOrEqual(close.frame.height, 44)
    XCTAssertGreaterThanOrEqual(close.frame.width, 44)
    XCTAssertEqual(favorite.label, saved ? "Remove from favorites" : "Add to favorites")
    XCTAssertTrue(share.label.hasPrefix(kind == "person" ? "Share public lists" : "Share list"))
    if !saved {
      capture(kind == "person" ? "Person shortcuts" : "List shortcuts")
      share.tap()
      let copy = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Copy'")).firstMatch
      wait(copy)
      copy.tap()
      XCTAssertTrue(copy.waitForNonExistence(timeout: 8))
    }
    favorite.tap()
    XCTAssertTrue(share.waitForNonExistence(timeout: 10))
  }

  private func ownerRoundTrip(daily: Bool) throws {
    continueAfterFailure = false
    app.launch()
    if app.buttons["Kirjaudu"].exists { tap("English") }
    if !app.buttons["Sign in"].waitForExistence(timeout: 4) { signOut() }
    wait(app.staticTexts["Rehearsal · Test accounts only"])
    login("pilot" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(6)))
    if daily {
      let shared = app.switches["Include lists I’ve been given access to"]
      wait(shared)
      shared.tap()
      selectTab("Browse")
      wait(app.staticTexts["Test data"])
      let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.49))
      let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.49))
      start.press(forDuration: 0.08, thenDragTo: end)
      let selected = NSPredicate(format: "isSelected == true")
      wait(for: [XCTNSPredicateExpectation(predicate: selected, object: app.buttons["Wishes"])], timeout: 8)
      capture("Browse swipe")
      let segment = app.buttons["Wishes"].coordinate(withNormalizedOffset: CGVector(dx: 0.6, dy: 0.5))
      segment.press(forDuration: 0.08, thenDragTo: segment.withOffset(CGVector(dx: -120, dy: 1)))
      wait(for: [XCTNSPredicateExpectation(predicate: selected, object: app.buttons["People"])], timeout: 8)
      let lower = app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.81))
      lower.press(forDuration: 0.08, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.81)))
      wait(for: [XCTNSPredicateExpectation(predicate: selected, object: app.buttons["Wishes"])], timeout: 8)
      let native = app.tabBars.firstMatch
      func destination(_ label: String) -> XCUIElement {
        native.exists ? native.buttons[label] : app.descendants(matching: .any).matching(identifier: label).firstMatch
      }
      let browse = destination("Browse")
      let favorites = destination("Favorites")
      let origin = browse.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      origin.press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.66)))
      XCTAssertTrue(app.buttons["Wishes"].isSelected)
      if native.exists {
        wait(for: [XCTNSPredicateExpectation(predicate: selected, object: browse)], timeout: 4)
      }
      browse.press(forDuration: 0.1, thenDragTo: favorites)
      wait(app.staticTexts["Favorites"])
      wait(app.staticTexts["Test data"])
      if native.exists {
        wait(for: [XCTNSPredicateExpectation(predicate: selected, object: favorites)], timeout: 4)
        favorites.press(forDuration: 0.1, thenDragTo: destination("My lists"))
        wait(app.staticTexts["My lists"])
        destination("My lists").press(forDuration: 0.1, thenDragTo: destination("Reservations"))
        wait(app.staticTexts["My reservations"])
      } else {
        selectTab("Reservations")
      }
      wait(app.staticTexts["Test data"])
      selectTab("My lists")
    } else {
      wait(app.staticTexts["Private lists only"])
    }
    tap("create-list")
    let title = app.textFields["edit-title"]
    wait(title)
    if !daily {
      wait(app.staticTexts["Private list · Premium"])
      XCTAssertFalse(app.buttons["Public"].exists)
    }
    title.tap()
    enter("Reading nook", into: title)
    tap("save-list")
    wait(app.buttons["add-wish"], 20)
    if daily {
      tap("share-access")
      wait(app.buttons["preview-card"])
      tap("list-access")
      wait(app.buttons["manage-access"])
      tap("Back")
      tap("Back")
    } else {
      XCTAssertFalse(app.buttons["Share list"].exists)
    }
    tap("add-wish")
    wait(title)
    title.tap()
    enter("Desk lamp", into: title)
    tap("save-wish")
    wait(app.staticTexts["Desk lamp"], 20)
    if daily {
      wait(app.buttons["reserve-wish"])
    } else {
      XCTAssertFalse(app.buttons["reserve-wish"].exists)
      XCTAssertFalse(app.buttons["Share wish"].exists)
    }
    checkpoint("web-edit")
    let pull = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
    pull.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75)))
    wait(app.staticTexts["Green desk lamp"])
    if daily {
      tap("reserve-wish")
      tap("confirm-reservation")
      wait(app.staticTexts["Reserved by you"], 20)
      tap("cancel-reservation")
      tap("confirm-release")
      wait(app.staticTexts["Available"])
    }
    app.terminate()
    app.launch()
    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Reading nook'")).firstMatch
    wait(row)
    if daily {
      row.press(forDuration: 0.8)
      checkCardShortcuts("list", saved: false)
    }
    row.tap()
    wait(app.buttons["add-wish"])
    if daily {
      wait(app.buttons["favorite-list"])
      XCTAssertEqual(app.buttons["favorite-list"].firstMatch.label, "Remove from favorites")
    }
    let card = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Green desk lamp'")).firstMatch
    wait(card)
    if daily {
      let neighbor = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Linen reading cushion'")).firstMatch
      wait(neighbor)
      XCTAssertEqual(card.frame.minY, neighbor.frame.minY, accuracy: 1)
      XCTAssertEqual(card.frame.maxY, neighbor.frame.maxY, accuracy: 1)
      app.swipeUp()
      capture("Mixed card heights")
      card.press(forDuration: 0.8)
      checkShortcutRows(["favorite-wish", "quick-reserve", "quick-copy"])
      capture("Wish shortcuts")
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.22)).tap()
      XCTAssertTrue(app.buttons["quick-copy"].waitForNonExistence(timeout: 4))
      wait(card)
      card.press(forDuration: 0.8)
      wait(app.buttons["quick-reserve"])
      let handle = app.otherElements["sheet-header"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.22))
      handle.press(forDuration: 0.08, thenDragTo: handle.withOffset(CGVector(dx: 0, dy: 140)))
      XCTAssertTrue(app.buttons["quick-reserve"].waitForNonExistence(timeout: 4))
      wait(card)
      card.press(forDuration: 0.8)
      wait(app.buttons["quick-reserve"])
      tap("quick-reserve")
      wait(app.buttons["confirm-reservation"])
      tap("Cancel")
      wait(card)
      tap("Back")
      let shared = app.switches["Include lists I’ve been given access to"]
      wait(shared)
      XCTAssertEqual(shared.value as? String, "1")
      #if CHECK_SHARING
      shareIdea(photo: false)
      shareIdea(photo: true)
      #endif
      selectTab("Browse")
      tap("People")
      let username = "e2e-pilot" + String(URL(string: "CHECK_URL")!.lastPathComponent.prefix(6))
      let search = app.textFields["collection-search"]
      wait(search)
      search.tap()
      enter(username, into: search)
      let person = app.buttons["record-person-" + username]
      wait(person)
      person.press(forDuration: 0.8)
      checkCardShortcuts("person", saved: false)
      person.tap()
      wait(app.buttons["Share public lists"])
      wait(app.buttons["favorite-person"])
      XCTAssertEqual(app.buttons["favorite-person"].firstMatch.label, "Remove from favorites")
      selectTab("Favorites")
      wait(row)
      tap("People")
      wait(person)
      person.press(forDuration: 0.8)
      checkCardShortcuts("person", saved: true)
      wait(app.staticTexts["Nothing saved here yet."])
      XCTAssertFalse(person.exists)
      tap("Lists")
      wait(row)
      row.press(forDuration: 0.8)
      checkCardShortcuts("list", saved: true)
      wait(app.staticTexts["Nothing saved here yet."])
      XCTAssertFalse(row.exists)
    }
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
    app.scrollViews.firstMatch.swipeDown()
    wait(app.staticTexts["Reserved"])
    XCTAssertFalse(app.buttons["cancel-reservation"].exists)
    checkpoint("web-cancel")
    app.scrollViews.firstMatch.swipeDown()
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
    tap("confirm-reservation")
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
    tap("confirm-release")
    wait(app.staticTexts["Available"])
    checkpoint("phone-canceled")
    signOut()
  }
}
