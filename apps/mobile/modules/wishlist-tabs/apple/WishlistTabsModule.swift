import ExpoModulesCore
import UIKit

public final class WishlistTabsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WishlistTabs")

    View(WishlistTabsView.self) {
      Events("onApproach", "onSelect")
      Prop("destinations") { (view, destinations: [Destination]) in
        view.destinations = destinations
      }
      Prop("selection") { (view, selection: String) in
        view.selection = selection
      }
      Prop("disabled") { (view, disabled: Bool) in
        view.disabled = disabled
      }
      Prop("dark") { (view, dark: Bool) in
        view.dark = dark
      }
      OnViewDidUpdateProps { view in view.applySelection() }
    }
  }
}

struct Destination: Record {
  @Field var key: String = ""
  @Field var title: String = ""
  @Field var symbol: String = ""
}

// A native tab bar accepts drops far above it. Observe the release without
// recognizing a second gesture or interfering with UIKit and VoiceOver.
private final class TabContact: UIGestureRecognizer {
  private var start: CGPoint?
  var approach: ((CGPoint?) -> Void)?
  private(set) var cancelled = false
  private(set) var dragged = false

  override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
  override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    start = touches.first?.location(in: view)
    dragged = false
    cancelled = touches.count > 1
    approach?(cancelled ? nil : start)
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let start, let point = touches.first?.location(in: view) else { return }
    if hypot(point.x - start.x, point.y - start.y) > 10 { dragged = true }
    if dragged && !cancelled { approach?(point) }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    if let view, let point = touches.first?.location(in: view) {
      cancelled = cancelled || !view.bounds.contains(point)
    }
    if cancelled { approach?(nil) }
    state = .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    cancelled = true
    approach?(nil)
    state = .failed
  }

  override func reset() {
    super.reset()
    start = nil
    // Also cover selection delivered later in the same touch event.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.start == nil else { return }
      self.cancelled = false
      self.dragged = false
    }
  }
}

// UIKit owns hit testing, finger tracking, the lens and accessibility.
// A touch can start a read, but only UIKit can select a destination.
final class WishlistTabsView: ExpoView, UITabBarDelegate {
  private static let yellow = UIColor(red: 1, green: 216/255, blue: 3/255, alpha: 1)
  private static let ink = UIColor(red: 41/255, green: 39/255, blue: 49/255, alpha: 1)
  let onSelect = EventDispatcher()
  let onApproach = EventDispatcher()
  private let bar = UITabBar()
  private let contact = TabContact()
  private var hinted: String?
  private var appliedSelection: String?
  var selection = ""
  var disabled = false
  var dark = false
  var destinations: [Destination] = []

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    bar.delegate = self
    contact.delaysTouchesEnded = false
    contact.cancelsTouchesInView = false
    contact.approach = { [weak self] point in self?.approach(point) }
    bar.addGestureRecognizer(contact)
    if #available(iOS 17.0, *) {
      registerForTraitChanges([
        UITraitLegibilityWeight.self, UITraitVerticalSizeClass.self
      ]) { (view: WishlistTabsView, _: UITraitCollection) in
        view.updateSelectedIcons()
      }
    }
    addSubview(bar)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bar.frame != bounds { bar.frame = bounds }
  }

  // The lens can cross several items per drag. Only send changes, never
  // continuous coordinates. A miss at a glass inset just discards the hint.
  private func approach(_ point: CGPoint?) {
    var key: String?
    if !disabled, let point, bar.bounds.contains(point), !destinations.isEmpty {
      let slot = Int(point.x / bar.bounds.width * CGFloat(destinations.count))
      let index = bar.effectiveUserInterfaceLayoutDirection == .rightToLeft
        ? destinations.count - 1 - slot : slot
      if destinations.indices.contains(index), destinations[index].key != selection {
        key = destinations[index].key
      }
    }
    guard hinted != key else { return }
    hinted = key
    onApproach(["key": key ?? ""])
  }

  // On pale glass, outline the yellow fill in the same ink as the wordmark
  // heart. Draw once per appearance change, never while tracking the finger.
  private func updateSelectedIcons() {
    let configuration = UIImage.SymbolConfiguration(
      pointSize: traitCollection.verticalSizeClass == .compact ? 17 : 22,
      weight: traitCollection.legibilityWeight == .bold ? .bold : .medium
    )
    for (item, destination) in zip(bar.items ?? [], destinations) {
      let symbol = destination.symbol == "list.bullet" ? "list.bullet.rectangle" : destination.symbol
      let filled = UIImage(systemName: symbol + ".fill")
      guard !dark,
            let fill = filled?.applyingSymbolConfiguration(configuration),
            let outline = UIImage(systemName: symbol, withConfiguration: configuration) else {
        item.selectedImage = filled
        continue
      }
      let bounds = CGRect(origin: .zero, size: outline.size)
      item.selectedImage = UIGraphicsImageRenderer(bounds: bounds).image { _ in
        fill.withTintColor(Self.yellow, renderingMode: .alwaysOriginal).draw(in: bounds)
        outline.withTintColor(Self.ink, renderingMode: .alwaysOriginal).draw(in: bounds)
      }.withRenderingMode(.alwaysOriginal)
    }
  }

  func applySelection() {
    let style: UIUserInterfaceStyle = dark ? .dark : .light
    let appearanceChanged = bar.overrideUserInterfaceStyle != style
    let itemsChanged = bar.items?.map(\.title) != destinations.map(\.title)
    if appearanceChanged {
      bar.overrideUserInterfaceStyle = style
      bar.tintColor = dark ? Self.yellow : Self.ink
    }
    if itemsChanged {
      bar.items = destinations.enumerated().map { index, destination in
        let image = UIImage(systemName: destination.symbol)
        let item = UITabBarItem(title: destination.title, image: image, tag: index)
        item.accessibilityIdentifier = destination.title
        return item
      }
    }
    if itemsChanged || appearanceChanged { updateSelectedIcons() }
    // Suspending the session is a temporary input lock. Flipping each
    // item's enabled state can leave the selected lens dim on resume.
    if bar.isUserInteractionEnabled == disabled || appearanceChanged {
      bar.isUserInteractionEnabled = !disabled
      bar.accessibilityElementsHidden = disabled
      bar.tintAdjustmentMode = disabled ? .automatic : .normal
      if disabled { hinted = nil }
    }
    // A render during a drag must not push the previous JS value back
    // over a selection UIKit has just made.
    guard itemsChanged || appliedSelection != selection else { return }
    syncSelection()
  }

  private func syncSelection() {
    guard let index = destinations.firstIndex(where: { $0.key == selection }),
          let items = bar.items, items.indices.contains(index) else { return }
    appliedSelection = selection
    if bar.selectedItem !== items[index] { bar.selectedItem = items[index] }
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    guard !disabled, destinations.indices.contains(item.tag) else { return }
    hinted = nil
    let key = destinations[item.tag].key
    if contact.cancelled || (contact.dragged && key == selection) {
      // UIKit can finish updating selectedItem *after* the delegate callback.
      // Reconcile on the next run loop, outside the live tracking gesture.
      DispatchQueue.main.async { [weak self] in self?.syncSelection() }
      return
    }
    onSelect(["key": key])
  }
}
