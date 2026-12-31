import { mountTryOn } from "./tryon.js?v=rigid6";
import {
  applyDocument,
  etaLabel,
  getLang,
  govLabel,
  lensLabel,
  listJoin,
  frameMoney,
  money,
  onLang,
  payLabel,
  productName,
  productText,
  searchBits,
  setLang,
  shopAddress,
  t,
  term,
} from "./locale.js?v=rigid6";

const CART_KEY = "moslem-cart-v1";
const STEPS = ["تم التجهيز", "جاري التغليف", "خرج للتوصيل"];

let catalog = [];
let shop = {};
let governorates = [];
let lenses = [];
let payments = [];
let viewToken = 0;
let teardown = () => {};
let tryonApi = null;
let toastTimer = 0;

const view = document.getElementById("view");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function off(product) {
  if (!product.old_price || product.old_price <= product.price) return 0;
  return Math.round((1 - product.price / product.old_price) * 100);
}

function byId(id) {
  return catalog.find((item) => item.id === id) || null;
}

function lensById(id) {
  return lenses.find((item) => item.id === id) || null;
}

function getCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function setCart(items) {
  localStorage.setItem(CART_KEY, JSON.stringify(items));
}

function cartCount() {
  return getCart().reduce((sum, line) => sum + Number(line.qty || 0), 0);
}

function unitPrice(line) {
  const product = byId(line.productId);
  const lens = lensById(line.lens);
  if (!product) return 0;
  return product.price + (lens ? lens.price : 0);
}

function cartSubtotal() {
  return getCart().reduce((sum, line) => sum + unitPrice(line) * Number(line.qty || 0), 0);
}

function addToCart(product, lensId, qty) {
  if (!product || product.stock <= 0) {
    toast(t("outToast"));
    return false;
  }
  if (!Number(product.price)) {
    toast(t("priceUnset"));
    return false;
  }
  const cart = getCart();
  const id = `${product.id}::${lensId}`;
  const found = cart.find((line) => line.id === id);
  const next = (found ? found.qty : 0) + qty;
  if (next > product.stock || next > 5) {
    toast(t("stockLeft", { n: Math.min(product.stock, 5) }));
    return false;
  }
  if (found) found.qty = next;
  else cart.push({ id, productId: product.id, lens: lensId, qty });
  setCart(cart);
  refreshChrome(parseRoute());
  return true;
}

function changeQty(lineId, delta) {
  const cart = getCart();
  const line = cart.find((item) => item.id === lineId);
  if (!line) return;
  const product = byId(line.productId);
  const stock = product ? product.stock : 0;
  line.qty += delta;
  if (line.qty <= 0) setCart(cart.filter((item) => item.id !== lineId));
  else {
    line.qty = Math.min(line.qty, stock || line.qty, 5);
    setCart(cart);
  }
  refreshChrome(parseRoute());
}

function removeLine(lineId) {
  setCart(getCart().filter((item) => item.id !== lineId));
  refreshChrome(parseRoute());
}

function toast(html) {
  const node = document.getElementById("toast");
  node.innerHTML = html;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 3400);
}

function parseRoute() {
  const raw = location.hash.replace(/^#/, "") || "/";
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { decoded = raw; }
  const [path, queryText] = decoded.split("?");
  const parts = path.split("/").filter(Boolean);
  const query = new URLSearchParams(queryText || "");
  const name = parts[0] || "home";
  return { name, id: parts[1] || "", parts, query };
}

function shopHref(params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (!value || value === "الكل" || value === "featured") return;
    if (key === "sale" && value !== "1" && value !== true) return;
    query.set(key, value === true ? "1" : value);
  });
  const text = query.toString();
  return `#/shop${text ? `?${text}` : ""}`;
}

function navKey(route) {
  if (route.name === "lenses") return "lenses";
  if (route.name !== "shop") return "";
  const query = route.query;
  if (query.get("deal") === "1") return "sale";
  if (query.get("sort") === "sold" && !query.get("kind") && !query.get("audience") && !query.get("category")) return "best";
  if (query.get("audience") === "رجالي" && !query.get("kind")) return "men";
  if (query.get("audience") === "حريمي" && !query.get("kind")) return "women";
  if (query.get("audience") === "أطفال" && !query.get("kind")) return "kids";
  if (query.get("kind") === "شمسية" && !query.get("audience")) return "sun";
  if (query.get("kind") === "طبية" && !query.get("audience")) return "medical";
  if (query.get("category") === "رياضي" && !query.get("kind") && !query.get("audience")) return "sports";
  if (query.get("kind") === "قراءة" && !query.get("audience")) return "reading";
  return "";
}

function setMenu(open) {
  const menu = document.getElementById("side-menu");
  const scrim = document.getElementById("menu-scrim");
  if (!menu || !scrim) return;
  menu.classList.toggle("is-open", open);
  scrim.hidden = !open;
  document.body.classList.toggle("menu-open", open);
  document.getElementById("open-menu")?.setAttribute("aria-expanded", open ? "true" : "false");
}

function refreshChrome(route) {
  const count = cartCount();
  const badge = document.getElementById("cart-count");
  badge.textContent = String(count);
  badge.hidden = count <= 0;
  const key = navKey(route);
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.dataset.nav === key) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function closeSearch() {
  const dialog = document.getElementById("search");
  if (dialog.open) dialog.close();
}

function matches(product, text) {
  const hay = searchBits(product).toLowerCase();
  return text.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

function stockLabel(stock) {
  if (stock <= 0) return t("outLong");
  if (stock <= 3) return t("lastN", { n: stock });
  return t("available");
}

function brandLabel(brand) {
  const value = String(brand || "");
  if (value === "نظارات مسلم" || value === "مسلم" || /^(moslem|muslam|muslem)$/i.test(value)) return "Muslim";
  return term(value);
}

function bestsellerIds() {
  return new Set(
    catalog
      .slice()
      .sort((a, b) => Number(b.sold || 0) - Number(a.sold || 0))
      .slice(0, 4)
      .map((item) => item.id),
  );
}

function waHref(text) {
  const digits = String(shop.phone || "01148005679").replace(/\D/g, "");
  const waPhone = digits.startsWith("0") ? `2${digits}` : digits;
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
}

function openBuy(id, qty) {
  const product = byId(id);
  if (!product || product.stock <= 0) {
    toast(t("outToast"));
    return;
  }
  if (!Number(product.price)) {
    toast(t("priceUnset"));
    return;
  }
  const dialog = document.getElementById("buy-choice");
  dialog.dataset.product = product.id;
  dialog.dataset.qty = String(Math.max(1, Math.min(5, Number(qty) || 1)));
  document.getElementById("buy-choice-name").textContent = `${brandLabel(product.brand)} · ${productName(product.name)}`;
  document.getElementById("buy-wa").hidden = true;
  document.getElementById("buy-wa-link").href = waHref("برجاء ارسال الكشف والعدسه المحدده");
  if (!dialog.open) dialog.showModal();
}

function card(product) {
  const discount = off(product);
  const gone = product.stock <= 0;
  const best = product.badge === "bestseller" || (!product.badge && bestsellerIds().has(product.id));
  const flags = [
    best ? `<span class="flag">BESTSELLER</span>` : "",
    discount ? `<span class="flag sale">${discount}% OFF</span>` : "",
    gone ? `<span class="flag sold">SOLD OUT</span>` : "",
  ].filter(Boolean).join("");
  return `
    <article class="card${gone ? " is-out" : ""}">
      <a class="card-hit" href="#/product/${encodeURIComponent(product.id)}">
        <span class="card-visual">
          ${flags ? `<span class="flags">${flags}</span>` : ""}
          <img src="${esc(product.image)}" alt="${esc(productName(product.name))}">
        </span>
        <span class="card-brand">${esc(brandLabel(product.brand))}</span>
        <span class="card-name">${esc(productName(product.name))}</span>
        <span class="card-price${discount ? " is-sale" : ""}">${discount ? `<s>${money(product.old_price)}</s>` : ""}<strong>${frameMoney(product.price)}</strong></span>
      </a>
    </article>
  `;
}

function filtered(route) {
  const query = route.query;
  let items = catalog.slice();
  const q = (query.get("q") || "").trim();
  const kind = query.get("kind") || "";
  const audience = query.get("audience") || "";
  const category = query.get("category") || "";
  const brand = query.get("brand") || "";
  const sale = query.get("sale") === "1";
  const deal = query.get("deal") === "1";
  const sort = query.get("sort") || "featured";
  if (q) items = items.filter((item) => matches(item, q));
  if (kind) items = items.filter((item) => item.kind === kind);
  if (audience) {
    items = items.filter((item) => item.audience === audience || (audience !== "أطفال" && item.audience === "للجميع"));
  }
  if (category) items = items.filter((item) => item.category === category);
  if (brand) items = items.filter((item) => item.brand === brand);
  if (sale) items = items.filter((item) => off(item) > 0);
  if (deal) items = items.filter((item) => off(item) > 0);
  if (sort === "price-asc") items.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") items.sort((a, b) => b.price - a.price);
  if (sort === "sold") items.sort((a, b) => b.sold - a.sold);
  return items;
}

function shopTitle(route) {
  const query = route.query;
  if (query.get("deal") === "1") return t("saleMenu");
  if (query.get("sort") === "sold" && !query.get("kind") && !query.get("audience")) return t("bestsellers");
  if (query.get("audience") === "رجالي" && !query.get("kind")) return t("men");
  if (query.get("audience") === "حريمي" && !query.get("kind")) return t("women");
  if (query.get("sale") === "1" && !query.get("kind")) return t("deals");
  if (query.get("audience") === "أطفال") return t("kids");
  if (query.get("kind") === "شمسية" && query.get("audience") === "رجالي") return t("sunMen");
  if (query.get("kind") === "شمسية" && query.get("audience") === "حريمي") return t("sunWomen");
  if (query.get("kind") === "شمسية") return t("sunTitle");
  if (query.get("kind") === "طبية") return t("medicalTitle");
  if (query.get("kind") === "قراءة") return t("reading");
  if (query.get("category") === "رياضي" && !query.get("kind") && !query.get("audience")) return t("sports");
  if (query.get("brand")) return term(query.get("brand"));
  if (query.get("q")) return t("results", { q: query.get("q") });
  return t("collection");
}

function unique(key) {
  return [...new Set(catalog.map((item) => item[key]).filter(Boolean))];
}

function option(value, label, current) {
  return `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(label)}</option>`;
}

function lensesHtml() {
  const cards = lenses.map((item) => `
    <article class="lens-card">
      <h2>${esc(lensLabel(item))}</h2>
      <p>${esc(item.price ? t("lensAdded") : t("lensIncluded"))}</p>
      ${item.price ? `<strong>+${money(item.price)}</strong>` : ""}
    </article>
  `).join("");
  return `
    <section class="wrap page">
      <p class="kicker">LENS TYPES</p>
      <h1>${esc(t("lensTypes"))}</h1>
      <p class="lead">${esc(t("lensIntro"))}</p>
      <div class="lens-list">${cards}</div>
    </section>
  `;
}

function homeHtml() {
  return `
    <section class="vto-banner">
      <p class="vto-kicker">3D LIVE TRY-ON</p>
      <h2>${esc(t("vtoTitle"))}</h2>
      <p>${esc(t("vtoBody"))}</p>
      <a class="btn light" href="#/tryon">${esc(t("vtoCta"))}</a>
    </section>
    <section class="wrap shop-grid"><div class="grid">${catalog.map(card).join("")}</div></section>
  `;
}

function shopHtml(route) {
  const items = filtered(route);
  return `
    <section class="wrap shop-grid">
      <h1 class="grid-title">${esc(shopTitle(route))}</h1>
      ${items.length ? `<div class="grid">${items.map(card).join("")}</div>` : `<p class="empty">${esc(t("emptySection"))}</p>`}
    </section>
  `;
}

function productHtml(id) {
  const product = byId(id);
  if (!product) {
    return `<section class="wrap page"><h1>${esc(t("missingFrame"))}</h1><p class="empty"><a href="#/shop">${esc(t("backShop"))}</a></p></section>`;
  }
  const discount = off(product);
  const related = catalog.filter((item) => item.id !== product.id && item.kind === product.kind).slice(0, 4);
  const shown = productName(product.name);
  return `
    <section class="wrap page">
      <nav class="crumbs" aria-label="${esc(t("crumbs"))}">
        <a href="#/">${esc(t("home"))}</a><span>/</span>
        <a href="${shopHref({ kind: product.kind })}">${esc(term(product.kind))}</a><span>/</span>
        <span>${esc(shown)}</span>
      </nav>
      <div class="pdp">
        <div class="pdp-gallery">
          <a class="try-live" href="#/tryon/${encodeURIComponent(product.id)}">${esc(t("tryLive"))}</a>
          <img src="${esc(product.image)}" alt="${esc(shown)}">
        </div>
        <div class="pdp-info">
          <p class="card-brand">${esc(brandLabel(product.brand))}</p>
          <h1>${esc(shown)}</h1>
          <div class="price-row${discount ? " is-sale" : ""}"><strong>${frameMoney(product.price)}</strong>${discount ? `<s>${money(product.old_price)}</s><span class="badge">SALE</span>` : ""}</div>
          <p class="lead">${esc(productText(product.name, product.description))}</p>
          <div class="facts">
            <span>${esc(term(product.color))} · ${esc(term(product.category))} · ${esc(term(product.audience))}</span>
            <span>${esc(stockLabel(product.stock))} · ${esc(t("rating", { n: product.rating }))}</span>
            <span>${esc(t("suits", { shapes: listJoin((product.face_shapes || []).map(term)) }))}</span>
          </div>
          <div class="buy-row">
            <label>${esc(t("qty"))}<input id="buy-qty" type="number" min="1" max="${Math.max(1, Math.min(product.stock, 5))}" value="1" ${product.stock ? "" : "disabled"}></label>
            <button class="btn" type="button" data-buy="${esc(product.id)}" ${product.stock && Number(product.price) ? "" : "disabled"}>${product.stock ? (Number(product.price) ? esc(t("buy")) : esc(t("priceUnset"))) : esc(t("soldOut"))}</button>
          </div>
          <p class="note">${esc(t("buyNote"))}</p>
        </div>
      </div>
      ${related.length ? `<div class="section"><div class="rail-head"><h2>${esc(t("related"))}</h2></div><div class="grid">${related.map(card).join("")}</div></div>` : ""}
    </section>
  `;
}

function lineHtml(line) {
  const product = byId(line.productId);
  const lens = lensById(line.lens);
  if (!product) {
    return `<article class="line"><div></div><div><h3>${esc(t("goneLine"))}</h3><button class="textish" type="button" data-remove="${esc(line.id)}">${esc(t("remove"))}</button></div><div></div></article>`;
  }
  return `
    <article class="line">
      <a href="#/product/${encodeURIComponent(product.id)}"><img src="${esc(product.image)}" alt=""></a>
      <div>
        <h3><a href="#/product/${encodeURIComponent(product.id)}">${esc(productName(product.name))}</a></h3>
        <p class="muted">${esc(brandLabel(product.brand))}${lens ? ` · ${esc(lensLabel(lens))}` : ""}</p>
        <div class="qty">
          <button type="button" data-qty="-1" data-line="${esc(line.id)}" aria-label="${esc(t("decrease"))}">−</button>
          <span>${line.qty}</span>
          <button type="button" data-qty="1" data-line="${esc(line.id)}" aria-label="${esc(t("increase"))}">+</button>
          <button type="button" class="textish" data-remove="${esc(line.id)}">${esc(t("remove"))}</button>
        </div>
      </div>
      <strong class="line-price">${money(unitPrice(line) * line.qty)}</strong>
    </article>
  `;
}

function cartHtml() {
  const lines = getCart();
  if (!lines.length) {
    return `<section class="wrap page"><p class="kicker">BAG</p><h1>${esc(t("emptyCart"))}</h1><p class="empty">${esc(t("emptyCartBody"))}</p><a class="btn" href="#/shop">${esc(t("shopCollection"))}</a></section>`;
  }
  return `
    <section class="wrap page">
      <p class="kicker">BAG</p>
      <h1>${esc(t("bagTitle"))}</h1>
      <div class="layout" style="margin-top:22px">
        <div>${lines.map(lineHtml).join("")}</div>
        <aside class="summary">
          <h2>${esc(t("summary"))}</h2>
          <div><span>${esc(t("frames"))}</span><strong>${money(cartSubtotal())}</strong></div>
          <p class="muted">${esc(t("shipNext"))}</p>
          <a class="btn block" href="#/checkout">${esc(t("checkout"))}</a>
          <a class="text-link" href="#/shop">${esc(t("continueShop"))}</a>
        </aside>
      </div>
    </section>
  `;
}

function checkoutHtml() {
  const lines = getCart();
  if (!lines.length) return cartHtml();
  const missing = lines.some((line) => !byId(line.productId));
  const medical = lines.some((line) => line.lens && line.lens !== "none" && byId(line.productId)?.kind === "طبية");
  const gov = governorates.map((item) => `<option value="${esc(item.name)}">${esc(govLabel(item.name))} · ${money(item.fee)}</option>`).join("");
  const pays = payments.map((item, index) => `<label><span><input type="radio" name="payment" value="${esc(item.id)}" ${index === 0 ? "checked" : ""}> ${esc(payLabel(item))}</span></label>`).join("");
  return `
    <section class="wrap page">
      <p class="kicker">CHECKOUT</p>
      <h1>${esc(t("checkout"))}</h1>
      <div class="layout" style="margin-top:22px">
        <form class="stack" id="checkout">
          ${missing ? `<p class="form-error">${esc(t("missingCart"))}</p>` : ""}
          <label>${esc(t("name"))}<input name="name" autocomplete="name" required placeholder="${esc(t("namePh"))}"></label>
          <label>${esc(t("phone"))}<input name="phone" autocomplete="tel" inputmode="tel" required placeholder="01xxxxxxxxx"></label>
          <label>${esc(t("gov"))}<select name="governorate" id="gov">${gov}</select></label>
          <label>${esc(t("address"))}<textarea name="address" required placeholder="${esc(t("addressPh"))}"></textarea></label>
          <fieldset class="lenses"><legend class="kicker">${esc(t("payment"))}</legend>${pays}</fieldset>
          <div class="pay-box" id="pay-box" hidden>
            <p id="pay-help"></p>
            <label style="margin-top:8px">${esc(t("transferRef"))}<input name="reference" placeholder="${esc(t("refPh"))}"></label>
          </div>
          ${medical ? `
            <div class="measures">
              <h3>${esc(t("rxTitle"))}</h3>
              <label>${esc(t("odSph"))}<input name="od_sph" inputmode="decimal" placeholder="0.00"></label>
              <label>${esc(t("osSph"))}<input name="os_sph" inputmode="decimal" placeholder="0.00"></label>
              <label>${esc(t("odCyl"))}<input name="od_cyl" inputmode="decimal" placeholder="0.00"></label>
              <label>${esc(t("osCyl"))}<input name="os_cyl" inputmode="decimal" placeholder="0.00"></label>
              <label>${esc(t("odAxis"))}<input name="od_axis" inputmode="numeric" placeholder="0"></label>
              <label>${esc(t("osAxis"))}<input name="os_axis" inputmode="numeric" placeholder="0"></label>
            </div>
            <p class="muted">${esc(t("rxNote"))}</p>
          ` : ""}
          <label>${esc(t("note"))}<textarea name="note" placeholder="${esc(t("notePh"))}"></textarea></label>
          <p class="form-error" id="checkout-error" hidden></p>
          <button class="btn" id="place" type="submit">${esc(t("placeOrder"))}</button>
        </form>
        <aside class="summary" id="summary"></aside>
      </div>
    </section>
  `;
}

function feeFor(name) {
  return governorates.find((item) => item.name === name) || governorates[0] || { fee: 0, eta: "" };
}

function siteBase() {
  const path = location.pathname || "/";
  return path.endsWith("/") ? path : path.replace(/[^/]*$/, "");
}

function readSavedOrder(id) {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(`moslem-order-${id}`) || "null");
    return parsed && parsed.id ? parsed : null;
  } catch {
    return null;
  }
}

function rememberOrder(data, lines) {
  const ship = feeFor(data.governorate);
  const detailed = lines.map((line) => {
    const product = byId(line.productId);
    const lens = lensById(line.lens);
    const unit = (product ? product.price : 0) + (lens ? lens.price : 0);
    return {
      name: product?.name || "إطار",
      qty: line.qty,
      lens_label: lens?.label || "",
      price: unit,
      image: product?.image || "",
    };
  });
  const subtotal = detailed.reduce((sum, line) => sum + line.price * Number(line.qty || 0), 0);
  const id = `MO-${Math.random().toString(16).slice(2, 8).toUpperCase()}`;
  const payment = payments.find((item) => item.id === data.payment);
  const text = [
    t("waHello"),
    t("waOrder", { id }),
    t("waName", { name: data.name }),
    t("waPhone", { phone: data.phone }),
    t("waAddress", { address: data.address, gov: govLabel(data.governorate) }),
    ...detailed.map((line) => `${line.name} × ${line.qty}${line.lens_label ? ` (${line.lens_label})` : ""}`),
    t("waTotal", { total: subtotal + Number(ship.fee || 0) }),
    data.note ? t("waNote", { note: data.note }) : "",
  ].filter(Boolean).join("\n");
  const digits = String(shop.phone || "01148005679").replace(/\D/g, "");
  const waPhone = digits.startsWith("0") ? `2${digits}` : digits;
  const order = {
    id,
    created: new Date().toISOString().slice(0, 16).replace("T", " "),
    status: STEPS[0],
    name: data.name,
    phone: data.phone,
    address: data.address,
    governorate: data.governorate,
    eta: ship.eta,
    fee: ship.fee,
    subtotal,
    total: subtotal + Number(ship.fee || 0),
    payment: payment?.label || data.payment,
    payment_ref: data.reference || "",
    lines: detailed,
    whatsapp: `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`,
  };
  sessionStorage.setItem(`moslem-order-${id}`, JSON.stringify(order));
  return order;
}

function paintSummary() {
  const box = view.querySelector("#summary");
  if (!box) return;
  const govName = view.querySelector("#gov")?.value || governorates[0]?.name;
  const ship = feeFor(govName);
  const subtotal = cartSubtotal();
  box.innerHTML = `
    <h2>${esc(t("yourOrder"))}</h2>
    ${getCart().map((line) => {
      const product = byId(line.productId);
      return `<div><span>${esc(product ? productName(product.name) : t("frameFallback"))} × ${line.qty}</span><span>${money(unitPrice(line) * line.qty)}</span></div>`;
    }).join("")}
    <div class="sum-row"><span>${esc(t("frames"))}</span><span>${money(subtotal)}</span></div>
    <div class="sum-row"><span>${esc(t("deliverTo", { gov: govLabel(govName || "") }))}</span><span>${money(ship.fee)}</span></div>
    <div class="sum-row total"><span>${esc(t("total"))}</span><span>${money(subtotal + ship.fee)}</span></div>
    <p class="muted">${esc(t("eta", { eta: etaLabel(ship.eta) }))}</p>
  `;
}

function bindCheckout() {
  const form = view.querySelector("#checkout");
  if (!form) return;
  const box = view.querySelector("#pay-box");
  const help = view.querySelector("#pay-help");
  const error = view.querySelector("#checkout-error");
  const describe = () => {
    const method = new FormData(form).get("payment");
    box.hidden = method === "cod";
    if (method === "instapay") help.textContent = t("instapayHelp", { account: shop.instapay });
    if (method === "vodafone") help.textContent = t("vodafoneHelp", { account: shop.vodafone });
  };
  form.addEventListener("change", () => {
    describe();
    paintSummary();
  });
  describe();
  paintSummary();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.hidden = true;
    const data = Object.fromEntries(new FormData(form).entries());
    const lines = getCart();
    if (!lines.length || lines.some((line) => !byId(line.productId))) {
      error.textContent = t("reviewCart");
      error.hidden = false;
      return;
    }
    const button = view.querySelector("#place");
    button.disabled = true;
    const measures = {
      od: { sph: data.od_sph, cyl: data.od_cyl, axis: data.od_axis },
      os: { sph: data.os_sph, cyl: data.os_cyl, axis: data.os_axis },
    };
    const finish = (orderId) => {
      setCart([]);
      sessionStorage.setItem("moslem-just-ordered", orderId);
      refreshChrome(parseRoute());
      location.hash = `#/order/${encodeURIComponent(orderId)}`;
    };
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.name,
          phone: data.phone,
          address: data.address,
          governorate: data.governorate,
          payment: data.payment,
          reference: data.reference || "",
          note: data.note || "",
          measures,
          lines: lines.map((line) => ({ product_id: line.productId, qty: line.qty, lens: line.lens })),
        }),
      });
      const raw = await response.text();
      let payload = null;
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = null;
      }
      if (payload && payload.error && response.status >= 400 && response.status < 500) {
        throw new Error(payload.error);
      }
      if (!response.ok || !payload || !payload.id) throw new Error("offline");
      finish(payload.id);
    } catch (err) {
      if (err && err.message && err.message !== "offline") {
        error.textContent = err.message;
        error.hidden = false;
        button.disabled = false;
        return;
      }
      finish(rememberOrder(data, lines).id);
    }
  });
}

function orderHtml(order, fresh) {
  const step = Math.max(0, STEPS.indexOf(order.status));
  const measureText = order.measures ? t("measureAttached") : "";
  return `
    <section class="wrap page">
      <p class="kicker">${fresh ? "THANK YOU" : "ORDER"}</p>
      <h1>${esc(fresh ? t("received") : t("orderStatus"))}</h1>
      <p class="order-id">${esc(order.id)}</p>
      <p>${fresh ? esc(t("receivedBody")) : esc(t("orderedOn", { date: order.created }))}</p>
      <div class="steps">${STEPS.map((label, index) => `<span class="${index <= step ? "is-on" : ""}">${esc(term(label))}</span>`).join("")}</div>
      <div class="layout">
        <div>
          ${(order.lines || []).map((line) => `
            <article class="line">
              <img src="${esc(line.image || "")}" alt="">
              <div>
                <h3>${esc(productName(line.name))}</h3>
                <p class="muted">${esc(term(line.lens_label || ""))} · ${esc(t("qtyLine", { n: line.qty }))}</p>
              </div>
              <strong>${money(line.price * line.qty)}</strong>
            </article>
          `).join("")}
        </div>
        <aside class="summary">
          <h2>${esc(t("handover"))}</h2>
          <p>${esc(order.name)}</p>
          <p>${esc(order.phone)}</p>
          <p>${esc(order.address)} — ${esc(govLabel(order.governorate))}</p>
          <p class="muted">${esc(t("eta", { eta: etaLabel(order.eta) }))}</p>
          <div class="sum-row"><span>${esc(t("frames"))}</span><span>${money(order.subtotal)}</span></div>
          <div class="sum-row"><span>${esc(t("shipFee"))}</span><span>${money(order.fee)}</span></div>
          <div class="sum-row total"><span>${esc(t("total"))}</span><span>${money(order.total)}</span></div>
          <p>${esc(t("payLine", { method: term(order.payment) }))}${order.payment_ref ? ` · ${esc(order.payment_ref)}` : ""}</p>
          ${measureText ? `<p class="muted">${esc(measureText)}</p>` : ""}
          ${order.whatsapp ? `<a class="btn block" href="${esc(order.whatsapp)}" target="_blank" rel="noopener">${esc(t("sendOrder"))}</a>` : ""}
        </aside>
      </div>
    </section>
  `;
}

function showOrder(order) {
  const fresh = sessionStorage.getItem("moslem-just-ordered") === order.id;
  if (fresh) sessionStorage.removeItem("moslem-just-ordered");
  view.innerHTML = orderHtml(order, fresh);
}

async function renderOrder(id, token) {
  document.title = t("docTitle", { title: t("orderStatus") });
  const saved = readSavedOrder(id);
  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(id)}`);
    const raw = await response.text();
    let payload = null;
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = null;
    }
    if (token !== viewToken) return;
    if (response.ok && payload && payload.id) {
      showOrder(payload);
      return;
    }
  } catch {
    if (token !== viewToken) return;
  }
  if (saved) {
    showOrder(saved);
    return;
  }
  view.innerHTML = `<section class="wrap page"><h1>${esc(t("noOrder"))}</h1><p class="empty">${esc(t("noOrderBody"))}</p><a class="btn" href="#/track">${esc(t("trackCta"))}</a></section>`;
}

function prose(kicker, title, body) {
  document.title = t("docTitle", { title });
  return `<article class="wrap prose"><p class="kicker">${esc(kicker)}</p><h1>${esc(title)}</h1>${body}</article>`;
}

function pageHtml(name) {
  const phone = esc(shop.phone || "");
  const wa = esc(shop.whatsapp || "#");
  if (name === "about") {
    return prose("THE SHOP", t("aboutTitle"), `
      <p>${esc(t("aboutP1"))}</p>
      <p>${esc(t("aboutP2"))}</p>
      <p>${esc(t("aboutP3"))}</p>
    `);
  }
  if (name === "shipping") {
    const rows = governorates.map((item) => `<tr><td>${esc(govLabel(item.name))}</td><td>${money(item.fee)}</td><td>${esc(etaLabel(item.eta))}</td></tr>`).join("");
    return prose("DELIVERY", t("shippingTitle"), `
      <p>${esc(t("shipIntro"))}</p>
      <table class="table"><thead><tr><th>${esc(t("govCol"))}</th><th>${esc(t("feeCol"))}</th><th>${esc(t("etaCol"))}</th></tr></thead><tbody>${rows}</tbody></table>
    `);
  }
  if (name === "returns") {
    return prose("RETURNS", t("returnsTitle"), `
      <p>${esc(t("returnsP1"))}</p>
      <p>${esc(t("returnsP2"))}</p>
      <p>${t("returnsP3", { phone: `<a href="${wa}" target="_blank" rel="noopener">${phone}</a>` })}</p>
    `);
  }
  if (name === "faq") {
    return prose("FAQ", t("faqTitle"), `
      <h2>${esc(t("faqCamQ"))}</h2>
      <p>${esc(t("faqCamA"))}</p>
      <h2>${esc(t("faqRxQ"))}</h2>
      <p>${esc(t("faqRxA"))}</p>
      <h2>${esc(t("faqPayQ"))}</h2>
      <p>${esc(t("faqPayA", { account: shop.instapay || "", phone: shop.phone || "" }))}</p>
      <h2>${esc(t("faqFromQ"))}</h2>
      <p>${esc(t("faqFromA", { address: shopAddress(shop.address || "باب اللوق") }))}</p>
    `);
  }
  if (name === "contact") {
    return prose("VISIT", t("contactTitle"), `
      <p>${esc(t("addressLabel", { address: shopAddress(shop.address || "") }))}</p>
      <p>${t("phoneLabel", { phone: `<a href="tel:${phone}">${phone}</a>` })}</p>
      <p><a href="${wa}" target="_blank" rel="noopener">${esc(t("whatsapp"))}</a></p>
      <p><a href="${esc(shop.instagram || "#")}" target="_blank" rel="noopener">${esc(t("instagram"))}</a></p>
      <p><a href="${esc(shop.facebook || "#")}" target="_blank" rel="noopener">${esc(t("facebook"))}</a></p>
    `);
  }
  if (name === "privacy") {
    return prose("PRIVACY", t("privacyTitle"), `
      <p>${esc(t("privacyP1"))}</p>
      <p>${esc(t("privacyP2"))}</p>
    `);
  }
  if (name === "terms") {
    return prose("TERMS", t("termsTitle"), `
      <p>${esc(t("termsP1"))}</p>
      <p>${esc(t("termsP2"))}</p>
      <p>${esc(t("termsP3"))}</p>
    `);
  }
  return prose("404", t("notFound"), `<p><a href="#/">${esc(t("backHome"))}</a></p>`);
}

function render(route, token) {
  const titles = {
    home: t("homeTitle"),
    shop: t("docTitle", { title: shopTitle(route) }),
    product: t("frameTitle"),
    cart: t("docTitle", { title: t("bagTitle") }),
    checkout: t("docTitle", { title: t("checkout") }),
    track: t("docTitle", { title: t("track") }),
    tryon: t("docTitle", { title: t("tryon") }),
    lenses: t("docTitle", { title: t("lensTypes") }),
  };
  if (titles[route.name]) document.title = titles[route.name];
  if (route.name === "home") return homeHtml();
  if (route.name === "shop") return shopHtml(route);
  if (route.name === "product") {
    const product = byId(route.id);
    if (product) document.title = t("docTitle", { title: productName(product.name) });
    return productHtml(route.id);
  }
  if (route.name === "cart") return cartHtml();
  if (route.name === "checkout") return checkoutHtml();
  if (route.name === "order") {
    renderOrder(route.id, token);
    return `<section class="wrap page"><p class="loading">${esc(t("loadingOrder"))}</p></section>`;
  }
  if (route.name === "track") {
    return `<section class="wrap page"><p class="kicker">TRACK</p><h1>${esc(t("track"))}</h1><form class="stack" id="track" style="max-width:460px;margin-top:18px"><label>${esc(t("orderNumber"))}<input name="id" required placeholder="MO-AB12CD" value="${esc(route.query.get("id") || "")}"></label><button class="btn" type="submit">${esc(t("showStatus"))}</button></form></section>`;
  }
  if (route.name === "tryon") return `<div id="try-root"></div>`;
  if (route.name === "lenses") return lensesHtml();
  return pageHtml(route.name);
}

function bind(route, token) {
  if (route.name === "home" || route.name === "shop") return null;
  if (route.name === "product") return null;
  if (route.name === "checkout") { bindCheckout(); return null; }
  if (route.name === "track") {
    view.querySelector("#track").addEventListener("submit", (event) => {
      event.preventDefault();
      const id = new FormData(event.target).get("id");
      location.hash = `#/order/${encodeURIComponent(String(id || "").trim())}`;
    });
    return null;
  }
  if (route.name === "tryon") {
    tryonApi = mountTryOn(view.querySelector("#try-root"), {
      products: catalog,
      initialId: route.id,
      lenses,
      money: frameMoney,
      onAdd(product, lens) {
        if (addToCart(product, lens, 1)) toast(`${esc(t("added", { name: productName(product.name) }))} <a href="#/cart">${esc(t("viewBag"))}</a>`);
      },
    });
    return () => {
      tryonApi.destroy();
      tryonApi = null;
    };
  }
  return null;
}

function show({ scroll = true, force = false } = {}) {
  const token = ++viewToken;
  const route = parseRoute();
  setMenu(false);
  if (!force && tryonApi && route.name === "tryon") {
    tryonApi.select(route.id);
    refreshChrome(route);
    closeSearch();
    return;
  }
  teardown();
  teardown = () => {};
  tryonApi = null;
  closeSearch();
  refreshChrome(route);
  const html = render(route, token);
  if (typeof html === "string") view.innerHTML = html;
  const extra = bind(route, token);
  if (typeof extra === "function") teardown = extra;
  if (scroll) window.scrollTo(0, 0);
}

function renderSearch(text) {
  const list = document.getElementById("search-results");
  const q = text.trim();
  if (!q) {
    list.innerHTML = "";
    return;
  }
  const found = catalog.filter((item) => matches(item, q)).slice(0, 8);
  list.innerHTML = found.map((item) => `
    <a href="#/product/${encodeURIComponent(item.id)}">
      <img src="${esc(item.image)}" alt="">
      <span>${esc(productName(item.name))}<br><small class="muted">${esc(brandLabel(item.brand))}</small></span>
      <em>${frameMoney(item.price)}</em>
    </a>
  `).join("") + `<a class="search-all" href="${shopHref({ q })}">${esc(t("searchAll"))}</a>`;
}

function bootChrome() {
  document.body.addEventListener("click", (event) => {
    const button = event.target.closest("[data-set-lang]");
    if (!button || button.dataset.setLang === getLang()) return;
    setLang(button.dataset.setLang);
  });
  document.getElementById("open-menu").addEventListener("click", () => setMenu(true));
  document.getElementById("close-menu").addEventListener("click", () => setMenu(false));
  document.getElementById("menu-scrim").addEventListener("click", () => setMenu(false));
  document.getElementById("side-menu").addEventListener("click", (event) => {
    if (event.target.closest("a")) setMenu(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setMenu(false);
  });
  document.getElementById("open-search").addEventListener("click", () => {
    setMenu(false);
    document.getElementById("search").showModal();
    document.getElementById("q").focus();
  });
  document.getElementById("close-search").addEventListener("click", closeSearch);
  document.getElementById("q").addEventListener("input", (event) => renderSearch(event.target.value));
  document.getElementById("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const q = document.getElementById("q").value.trim();
    if (q) location.hash = shopHref({ q });
    closeSearch();
  });
  document.getElementById("buy-plain").addEventListener("click", () => {
    const dialog = document.getElementById("buy-choice");
    const product = byId(dialog.dataset.product || "");
    const qty = Math.max(1, Number(dialog.dataset.qty || 1));
    if (product && addToCart(product, "none", qty)) {
      dialog.close();
      location.hash = "#/checkout";
    }
  });
  document.getElementById("buy-rx").addEventListener("click", () => {
    document.getElementById("buy-wa").hidden = false;
  });
  document.getElementById("buy-close").addEventListener("click", () => {
    document.getElementById("buy-choice").close();
  });
  view.addEventListener("click", (event) => {
    const buy = event.target.closest("[data-buy]");
    if (buy && !buy.disabled) {
      const qtyField = buy.closest(".pdp") ? view.querySelector("#buy-qty") : null;
      openBuy(buy.dataset.buy, qtyField ? qtyField.value : 1);
      return;
    }
    const add = event.target.closest("[data-add]");
    if (add) {
      const product = byId(add.dataset.add);
      if (!product) return;
      const lens = product.kind === "طبية" ? "plain" : "none";
      if (addToCart(product, lens, 1)) toast(`${esc(t("added", { name: productName(product.name) }))} <a href="#/cart">${esc(t("viewBag"))}</a>`);
      return;
    }
    const qty = event.target.closest("[data-qty]");
    if (qty) {
      changeQty(qty.dataset.line, Number(qty.dataset.qty));
      show({ scroll: false });
      return;
    }
    const remove = event.target.closest("[data-remove]");
    if (remove) {
      removeLine(remove.dataset.remove);
      show({ scroll: false });
    }
  });
  window.addEventListener("hashchange", () => show());
}

function applyBootstrap(data) {
  const base = siteBase();
  catalog = (data.products || []).map((item) => {
    const image = String(item.image || "");
    if (image && !/^(https?:|\/)/.test(image)) item.image = base + image;
    return item;
  });
  shop = data.shop || {};
  governorates = data.governorates || [];
  lenses = data.lenses || [];
  payments = data.payments || [];
}

async function loadBootstrap() {
  try {
    const response = await fetch("/api/bootstrap");
    const type = response.headers.get("content-type") || "";
    if (response.ok && type.includes("json")) return await response.json();
  } catch {
    /* النسخة المنشورة تقرأ الملف الثابت */
  }
  const response = await fetch(`${siteBase()}bootstrap.json`);
  if (!response.ok) throw new Error("bootstrap");
  return await response.json();
}

let ready = false;

async function boot() {
  applyDocument();
  onLang(() => {
    document.getElementById("buy-choice")?.close();
    closeSearch();
    if (ready) show({ scroll: false, force: true });
  });
  bootChrome();
  try {
    applyBootstrap(await loadBootstrap());
  } catch {
    view.innerHTML = `<section class="wrap page"><h1>${esc(t("catalogFail"))}</h1><p class="empty">${esc(t("catalogFailBody"))}</p></section>`;
    return;
  }
  ready = true;
  if (!location.hash) location.hash = "#/";
  else show();
}

boot();
