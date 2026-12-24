import Chart from "chart.js/auto";
import L from "leaflet";
import { createIcons,
  AlertCircle, AlertTriangle, ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, BarChart2,
  Bell, CheckCircle2, CircleDollarSign, Clock, Copy, Download, FileText, Home, LayoutGrid,
  LogOut, Mail, Map as MapIcon, Menu, MoreHorizontal, Package, Pencil, PhoneCall, Plus, RotateCcw,
  Search, SearchX, Settings, Shield, Sliders, SlidersHorizontal, Table2, Trash2, Truck, X
} from "lucide";
import "leaflet/dist/leaflet.css";
import "./styles/dashboard.css";
import { ASSETS, CITY_COORDS, ORDER_STATUSES, createDefaultState } from "./data/demo.js";

const icons = {
  AlertCircle, AlertTriangle, ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, BarChart2,
  Bell, CheckCircle2, CircleDollarSign, Clock, Copy, Download, FileText, Home, LayoutGrid,
  LogOut, Mail, Map: MapIcon, Menu, MoreHorizontal, Package, Pencil, PhoneCall, Plus, RotateCcw,
  Search, SearchX, Settings, Shield, Sliders, SlidersHorizontal, Table2, Trash2, Truck, X
};

const STATUS_STYLES = {
  "Created": "bg-slate-100 text-slate-600 border-slate-200/80",
  "Assigned": "bg-teal-100 text-teal-800 border-teal-200/80",
  "In Transit": "bg-amber-100 text-amber-800 border-amber-200/80",
  "Out for Delivery": "bg-brand-100 text-brand-700 border-brand-200/80",
  "Delivered": "bg-lime-100 text-lime-800 border-lime-200/80",
  "Completed": "bg-emerald-100 text-emerald-800 border-emerald-200/80"
};

const STORAGE_KEY = `heroes_logistics_state_v2:${new URL(".", location.href).pathname}`;

// State management and browser-local persistence
let appState = loadState();
let ui = {
  currentView: "orders",
  ordersMode: "cards", // "cards" (default 1:1 clone) or "table"
  orderStatusFilter: "All",
  carrierFilter: "ALL",
  orderSort: "default",
  searchQuery: "",
  selectedOrderId: "#HR00121",
  detailPanelOpen: true,
  chartTimeframe: "30D",
  // Table controls per view
  tableState: {
    orders: { sortCol: "id", sortDir: "asc", page: 1, perPage: 5, selected: [] },
    documents: { sortCol: "id", sortDir: "asc", page: 1, perPage: 5, statusFilter: "All", selected: [] },
    fleet: { sortCol: "id", sortDir: "asc", page: 1, perPage: 5, statusFilter: "All", selected: [] },
    billing: { sortCol: "id", sortDir: "desc", page: 1, perPage: 5, statusFilter: "All", selected: [] }
  }
};

const chartRegistry = {};
let miniMapInstance = null;
let modalMapInstance = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.orders) || !Array.isArray(parsed.fleet)) {
      return createDefaultState();
    }
    return parsed;
  } catch (e) {
    return createDefaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (e) {
    // Ignore storage quota errors in sandboxed iframes
  }
}

// =========================================================================
// 3. UTILITIES (HTML Escaping, Formatting, Chart Lifecycle, Image Fallback)
// =========================================================================
function esc(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatCurrency(val) {
  const n = Number(val) || 0;
  return "$" + n.toLocaleString("en-US");
}

function formatDistance(km) {
  const val = Number(km) || 0;
  if (appState.settings && appState.settings.distanceUnit === "mi") {
    return Math.round(val * 0.621371).toLocaleString("en-US") + " mi";
  }
  return val.toLocaleString("en-US") + " km";
}

function getVehicleImage(type) {
  if (type === "cargoVan") return ASSETS.cargoVan;
  if (type === "caboverTruck") return ASSETS.caboverTruck;
  return ASSETS.boxTruck;
}

function imgFallback(img, label) {
  if (img.dataset.fallbackApplied) return;
  img.dataset.fallbackApplied = "1";
  const text = (label || "HR").slice(0, 2).toUpperCase();
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'><rect width='120' height='120' fill='%23EEF2FF'/><text x='50%25' y='54%25' dominant-baseline='middle' text-anchor='middle' font-family='Inter,sans-serif' font-weight='700' font-size='38' fill='%234F46E5'>${text}</text></svg>`;
  img.src = "data:image/svg+xml;charset=UTF-8," + svg;
}

function destroyChart(key) {
  if (chartRegistry[key]) {
    try { chartRegistry[key].destroy(); } catch (e) {}
    delete chartRegistry[key];
  }
}

function destroyAllCharts() {
  Object.keys(chartRegistry).forEach(destroyChart);
}

function destroyMaps() {
  if (miniMapInstance) {
    try { miniMapInstance.remove(); } catch (e) {}
    miniMapInstance = null;
  }
  if (modalMapInstance) {
    try { modalMapInstance.remove(); } catch (e) {}
    modalMapInstance = null;
  }
}

function refreshIcons() {
  createIcons({ icons });
}

function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const colors = {
    success: "bg-slate-900 text-white border-slate-800",
    info: "bg-brand-600 text-white border-brand-700",
    warn: "bg-amber-600 text-white border-amber-700",
    error: "bg-rose-600 text-white border-rose-700"
  };
  const iconName = type === "error" ? "alert-circle" : type === "warn" ? "alert-triangle" : "check-circle-2";
  const el = document.createElement("div");
  el.className = `pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-xl border shadow-xl text-xs font-medium animate-modal ${colors[type] || colors.success}`;
  el.innerHTML = `<i data-lucide="${iconName}" class="w-4 h-4 shrink-0"></i><span>${esc(message)}</span>`;
  container.appendChild(el);
  refreshIcons();
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(6px)";
    el.style.transition = "all 0.2s ease";
    setTimeout(() => el.remove(), 220);
  }, 2800);
}

function animateCountUp(container) {
  const scope = container || document;
  scope.querySelectorAll("[data-countup]").forEach(el => {
    const target = parseFloat(el.dataset.countup);
    if (isNaN(target)) return;
    const prefix = el.dataset.prefix || "";
    const suffix = el.dataset.suffix || "";
    const duration = 520;
    const start = performance.now();
    function step(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = Math.round(target * eased);
      el.textContent = prefix + cur.toLocaleString("en-US") + suffix;
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}

function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(`Copied ${text} to clipboard`, "info")).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); showToast(`Copied ${text} to clipboard`, "info"); } catch (e) {}
  document.body.removeChild(ta);
}

// =========================================================================
// 4. SIDEBAR, HEADER & DROPDOWNS
// =========================================================================
const NAV_ITEMS = [
  { id: "overview", label: "Overview", icon: "home", cta: "New Order" },
  { id: "orders", label: "Orders", icon: "truck", cta: "New Order" },
  { id: "documents", label: "Manifests & Docs", icon: "file-text", cta: "New Document" },
  { id: "fleet", label: "Fleet & Vehicles", icon: "package", cta: "Add Vehicle" },
  { id: "billing", label: "Billing & Invoices", icon: "circle-dollar-sign", cta: "New Invoice" },
  { id: "analytics", label: "Analytics", icon: "bar-chart-2", cta: "Export Report" }
];

function renderSidebar() {
  const nav = document.getElementById("sidebar-nav");
  if (!nav) return;
  nav.innerHTML = NAV_ITEMS.map(item => {
    const active = ui.currentView === item.id;
    return `
      <button
        onclick="switchView('${item.id}')"
        data-nav-tip="${esc(item.label)}"
        aria-label="${esc(item.label)}"
        class="nav-btn relative w-full h-11 flex items-center justify-center transition-colors ${active ? "text-brand-600" : "text-slate-400 hover:text-slate-700"}"
      >
        ${active ? '<span class="absolute left-0 top-1/2 -translate-y-1/2 w-[3.5px] h-6 bg-brand-600 rounded-r-full"></span>' : ""}
        <span class="w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${active ? "bg-brand-50 text-brand-600" : "hover:bg-slate-100/80"}">
          <i data-lucide="${item.icon}" class="w-[19px] h-[19px]"></i>
        </span>
      </button>
    `;
  }).join("");
  bindSidebarTooltips();
}

function bindSidebarTooltips() {
  const tip = document.getElementById("sidebar-tooltip");
  if (!tip) return;
  document.querySelectorAll("[data-nav-tip]").forEach(btn => {
    btn.onmouseenter = () => {
      const rect = btn.getBoundingClientRect();
      tip.textContent = btn.getAttribute("data-nav-tip");
      tip.style.top = (rect.top + rect.height / 2 - 14) + "px";
      tip.style.left = (rect.right + 10) + "px";
      tip.style.opacity = "1";
      tip.style.transform = "translateX(0)";
    };
    btn.onmouseleave = () => {
      tip.style.opacity = "0";
      tip.style.transform = "translateX(-4px)";
    };
  });
}

function renderNotifications() {
  const list = document.getElementById("notif-list");
  const badge = document.getElementById("notif-badge");
  const pill = document.getElementById("notif-unread-pill");
  const unreadCount = appState.notifications.filter(n => n.unread).length;
  if (badge) {
    badge.textContent = unreadCount;
    badge.classList.toggle("hidden", unreadCount === 0);
  }
  if (pill) {
    pill.textContent = unreadCount ? `${unreadCount} new` : "All caught up";
  }
  if (!list) return;
  list.innerHTML = appState.notifications.map(n => `
    <div onclick="toggleNotificationRead('${n.id}')" class="px-4 py-3 cursor-pointer hover:bg-slate-50 transition-colors flex items-start gap-2.5 ${n.unread ? "bg-brand-50/40" : ""}">
      <span class="mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.unread ? "bg-brand-600" : "bg-slate-200"}"></span>
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-semibold text-slate-900 truncate">${esc(n.title)}</p>
          <span class="text-[10px] text-slate-400 shrink-0">${esc(n.time)}</span>
        </div>
        <p class="text-[11px] text-slate-500 mt-0.5 leading-snug">${esc(n.desc)}</p>
      </div>
    </div>
  `).join("");
}

function toggleNotificationRead(id) {
  const n = appState.notifications.find(x => x.id === id);
  if (n) {
    n.unread = !n.unread;
    saveState();
    renderNotifications();
  }
}

function markAllNotificationsRead() {
  appState.notifications.forEach(n => n.unread = false);
  saveState();
  renderNotifications();
  showToast("All notifications marked as read", "info");
}

function closeAllDropdowns() {
  ["notif-dropdown", "profile-dropdown", "quick-filter-popover"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add("hidden");
  });
}

function toggleNotifications(e) {
  e.stopPropagation();
  const el = document.getElementById("notif-dropdown");
  const wasHidden = el.classList.contains("hidden");
  closeAllDropdowns();
  if (wasHidden) el.classList.remove("hidden");
}

function toggleProfileDropdown(e) {
  e.stopPropagation();
  const el = document.getElementById("profile-dropdown");
  const wasHidden = el.classList.contains("hidden");
  closeAllDropdowns();
  if (wasHidden) el.classList.remove("hidden");
}

function toggleQuickFilterPopover(e) {
  e.stopPropagation();
  const el = document.getElementById("quick-filter-popover");
  const wasHidden = el.classList.contains("hidden");
  closeAllDropdowns();
  if (wasHidden) el.classList.remove("hidden");
}

function toggleMobileSidebar(open) {
  const sb = document.getElementById("app-sidebar");
  const bd = document.getElementById("mobile-sidebar-backdrop");
  if (!sb || !bd) return;
  if (open) {
    sb.classList.remove("-translate-x-full");
    bd.classList.remove("hidden");
  } else {
    sb.classList.add("-translate-x-full");
    bd.classList.add("hidden");
  }
}

function handleGlobalSearch(val) {
  ui.searchQuery = val.trim().toLowerCase();
  Object.values(ui.tableState).forEach(ts => ts.page = 1);
  renderCurrentView(false);
}

function applyCarrierFilter(val) {
  ui.carrierFilter = val;
  ui.tableState.orders.page = 1;
  renderCurrentView(false);
}

function applyOrderSort(val) {
  ui.orderSort = val;
  renderCurrentView(false);
}

function resetAllFilters() {
  ui.searchQuery = "";
  ui.orderStatusFilter = "All";
  ui.carrierFilter = "ALL";
  ui.orderSort = "default";
  const s = document.getElementById("global-search");
  if (s) s.value = "";
  const fc = document.getElementById("filter-carrier");
  if (fc) fc.value = "ALL";
  const fs = document.getElementById("filter-sort");
  if (fs) fs.value = "default";
  Object.values(ui.tableState).forEach(ts => {
    ts.page = 1;
    ts.statusFilter = "All";
    ts.selected = [];
  });
  closeAllDropdowns();
  renderCurrentView(false);
  showToast("Filters reset", "info");
}

function handleHeaderCta() {
  if (ui.currentView === "documents") return openDocModal();
  if (ui.currentView === "fleet") return openFleetModal();
  if (ui.currentView === "billing") return openInvoiceModal();
  if (ui.currentView === "analytics") return exportAllData();
  openOrderModal();
}

function switchView(viewId) {
  ui.currentView = viewId;
  toggleMobileSidebar(false);
  closeAllDropdowns();
  destroyAllCharts();
  destroyMaps();
  renderSidebar();

  const navMeta = NAV_ITEMS.find(n => n.id === viewId) || { label: "Settings", cta: "New Order" };
  const titleEl = document.getElementById("page-title");
  const ctaLabel = document.getElementById("header-cta-label");
  const searchEl = document.getElementById("global-search");
  if (titleEl) titleEl.textContent = navMeta.label;
  if (ctaLabel) ctaLabel.textContent = navMeta.cta;
  if (searchEl) {
    const placeholders = {
      orders: "Search orders by ID, status, or recipient...",
      overview: "Search shipments, drivers, or cities...",
      documents: "Search manifests, BOL ID, or carrier...",
      fleet: "Search trucks, models, drivers, or hubs...",
      billing: "Search invoices, clients, or order ID...",
      analytics: "Search carriers or metrics...",
      settings: "Search workspace settings..."
    };
    searchEl.placeholder = placeholders[viewId] || "Search...";
  }

  document.getElementById("detail-panel")?.classList.toggle("lg:flex", viewId === "orders" && ui.detailPanelOpen);

  renderCurrentView(true);
}

function renderCurrentView(animate = true) {
  const main = document.getElementById("main-content");
  if (!main) return;
  destroyAllCharts();
  destroyMaps();

  if (ui.currentView === "orders") {
    renderOrdersView(main, animate);
    renderDetailPanel();
  } else if (ui.currentView === "overview") {
    renderOverviewView(main, animate);
  } else if (ui.currentView === "documents") {
    renderDocumentsView(main, animate);
  } else if (ui.currentView === "fleet") {
    renderFleetView(main, animate);
  } else if (ui.currentView === "billing") {
    renderBillingView(main, animate);
  } else if (ui.currentView === "analytics") {
    renderAnalyticsView(main, animate);
  } else if (ui.currentView === "settings") {
    renderSettingsView(main, animate);
  }

  refreshIcons();
  if (animate) animateCountUp(main);
}

// =========================================================================
// 5. ORDERS VIEW (1:1 VISUAL CLONE OF SCREENSHOT + TABLE VIEW & FULL CRUD)
// =========================================================================
function getFilteredOrders() {
  let list = appState.orders.slice();
  if (ui.orderStatusFilter !== "All") {
    list = list.filter(o => o.status === ui.orderStatusFilter);
  }
  if (ui.carrierFilter !== "ALL") {
    list = list.filter(o => o.carrier === ui.carrierFilter);
  }
  if (ui.searchQuery) {
    const q = ui.searchQuery;
    list = list.filter(o =>
      o.id.toLowerCase().includes(q) ||
      o.status.toLowerCase().includes(q) ||
      o.assignedTo.toLowerCase().includes(q) ||
      o.address.toLowerCase().includes(q) ||
      o.driverName.toLowerCase().includes(q) ||
      o.truckId.toLowerCase().includes(q)
    );
  }
  if (ui.orderSort === "id_asc") list.sort((a, b) => a.id.localeCompare(b.id));
  else if (ui.orderSort === "id_desc") list.sort((a, b) => b.id.localeCompare(a.id));
  else if (ui.orderSort === "eta_asc") list.sort((a, b) => new Date(a.eta) - new Date(b.eta));
  else if (ui.orderSort === "progress_desc") list.sort((a, b) => b.progressPct - a.progressPct);
  return list;
}

function renderOrdersView(container, animate) {
  const allOrders = appState.orders;
  const counts = { All: allOrders.length };
  ORDER_STATUSES.forEach(st => {
    counts[st] = allOrders.filter(o => o.status === st).length;
  });

  const filtered = getFilteredOrders();
  const tabs = ["All", "Created", "Assigned", "In Transit", "Out for Delivery", "Delivered", "Completed"];

  container.innerHTML = `
    <div class="${animate ? "animate-view" : ""}">
      <!-- Status Filter Tabs Bar (Exact 1:1 visual structure) -->
      <div class="sticky top-0 z-20 bg-[#F7F8FA]/95 backdrop-blur-sm border-b border-slate-200/80 px-4 lg:px-6 flex items-center justify-between gap-3">
        <div class="flex items-center gap-5 overflow-x-auto no-scrollbar pt-3">
          ${tabs.map(tab => {
            const active = ui.orderStatusFilter === tab;
            return `
              <button
                onclick="setOrderStatusTab('${tab}')"
                class="pb-3 flex items-center gap-1.5 text-xs whitespace-nowrap border-b-2 transition-colors ${active ? "border-brand-600 text-slate-900 font-semibold" : "border-transparent text-slate-500 hover:text-slate-800 font-medium"}"
              >
                <span>${esc(tab)}</span>
                <span class="px-1.5 py-0.5 rounded text-[10px] tabular-nums font-semibold ${active ? "bg-brand-100 text-brand-700" : "bg-slate-200/75 text-slate-500"}">${counts[tab] || 0}</span>
              </button>
            `;
          }).join("")}
        </div>
        <!-- Cards vs Table Mode Switcher -->
        <div class="hidden sm:flex items-center bg-slate-200/70 p-0.5 rounded-lg shrink-0 my-2">
          <button onclick="setOrdersMode('cards')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-all ${ui.ordersMode === "cards" ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}">
            <i data-lucide="layout-grid" class="w-3.5 h-3.5"></i> Cards
          </button>
          <button onclick="setOrdersMode('table')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-all ${ui.ordersMode === "table" ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}">
            <i data-lucide="table-2" class="w-3.5 h-3.5"></i> Table
          </button>
        </div>
      </div>

      <div class="p-4 lg:p-5">
        ${ui.ordersMode === "cards" ? renderOrdersCardGrid(filtered) : renderOrdersTableHTML(filtered)}
      </div>
    </div>
  `;
}

function renderOrdersCardGrid(filtered) {
  if (filtered.length === 0) {
    return renderEmptyState("No matching shipments found", "Try adjusting your status tab, carrier filter, or search keywords.");
  }
  return `
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      ${filtered.map((o, idx) => {
        const isSelected = o.id === ui.selectedOrderId;
        const badgeCls = STATUS_STYLES[o.status] || STATUS_STYLES.Created;
        return `
          <div
            onclick="selectOrder('${esc(o.id)}')"
            style="animation-delay:${Math.min(idx * 35, 240)}ms"
            class="order-card animate-card cursor-pointer bg-white rounded-xl border ${isSelected ? "order-card-selected" : "border-slate-200/85 hover:border-brand-300"} p-4 flex flex-col justify-between relative overflow-hidden"
          >
            <!-- Top ID + Status Badge -->
            <div class="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <span class="text-[15px] font-bold tracking-tight text-slate-900 tabular-nums">${esc(o.id)}</span>
              <span onclick="event.stopPropagation(); cycleOrderStatus('${esc(o.id)}')" title="Click to advance status" class="px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer hover:opacity-85 transition-opacity ${badgeCls}">
                ${esc(o.status)}
              </span>
            </div>

            <!-- Middle Metadata + Studio Vehicle Image -->
            <div class="pt-3 flex items-end justify-between gap-2">
              <div class="space-y-2.5 min-w-0 flex-1 z-10">
                <div>
                  <p class="text-[10px] font-medium text-slate-400">Delivery address</p>
                  <p class="text-[11.5px] font-semibold text-slate-800 truncate mt-0.5" title="${esc(o.address)}">${esc(o.address)}</p>
                </div>
                <div>
                  <p class="text-[10px] font-medium text-slate-400">ETA</p>
                  <p class="text-[11.5px] font-semibold text-slate-800 tabular-nums mt-0.5">${esc(o.eta)}</p>
                </div>
                <div>
                  <p class="text-[10px] font-medium text-slate-400">Order assigned to</p>
                  <p class="text-[11.5px] font-semibold text-slate-800 truncate mt-0.5">${esc(o.assignedTo)}</p>
                </div>
              </div>
              <div class="w-[118px] h-[80px] shrink-0 flex items-end justify-end -mr-1 -mb-1">
                <img
                  src="${getVehicleImage(o.vehicleType)}"
                  alt="${esc(o.truckId)}"
                  onerror="imgFallback(this, 'TR')"
                  class="w-full h-full object-contain object-bottom mix-blend-multiply"
                />
              </div>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderOrdersTableHTML(filtered) {
  const ts = ui.tableState.orders;
  let rows = filtered.slice();
  rows.sort((a, b) => {
    const av = a[ts.sortCol] ?? "";
    const bv = b[ts.sortCol] ?? "";
    const cmp = typeof av === "number" ? av - bv : String(av).localeCompare(String(bv));
    return ts.sortDir === "asc" ? cmp : -cmp;
  });
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / ts.perPage));
  if (ts.page > totalPages) ts.page = totalPages;
  const start = (ts.page - 1) * ts.perPage;
  const pageRows = rows.slice(start, start + ts.perPage);
  const allChecked = pageRows.length > 0 && pageRows.every(r => ts.selected.includes(r.id));

  return `
    <div class="bg-white rounded-xl border border-slate-200/85 overflow-hidden">
      ${ts.selected.length > 0 ? `
        <div class="px-4 py-2.5 bg-brand-50 border-b border-brand-100 flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-semibold text-brand-800">${ts.selected.length} shipment(s) selected</span>
          <div class="flex items-center gap-2">
            <button onclick="bulkAdvanceOrders()" class="px-2.5 py-1 rounded-md bg-white border border-brand-200 text-brand-700 text-[11px] font-semibold hover:bg-brand-100 transition-colors">Advance Status</button>
            <button onclick="bulkDeleteItems('orders')" class="px-2.5 py-1 rounded-md bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700 transition-colors">Delete Selected</button>
          </div>
        </div>
      ` : ""}
      ${total === 0 ? renderEmptyState("No orders match your filter", "Reset filters to view all active shipments.") : `
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr class="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th class="py-3 pl-4 pr-2 w-9">
                  <input type="checkbox" ${allChecked ? "checked" : ""} onchange="toggleSelectAll('orders', this.checked)" class="rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                </th>
                ${renderSortTh("orders", "id", "Shipment ID")}
                ${renderSortTh("orders", "assignedTo", "Coordinator")}
                ${renderSortTh("orders", "address", "Destination")}
                ${renderSortTh("orders", "eta", "ETA")}
                ${renderSortTh("orders", "status", "Status")}
                <th class="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-xs">
              ${pageRows.map(o => `
                <tr onclick="selectOrder('${esc(o.id)}')" class="cursor-pointer transition-colors ${o.id === ui.selectedOrderId ? "bg-brand-50/50" : "hover:bg-slate-50/80"}">
                  <td class="py-3 pl-4 pr-2" onclick="event.stopPropagation()">
                    <input type="checkbox" ${ts.selected.includes(o.id) ? "checked" : ""} onchange="toggleRowSelect('orders', '${esc(o.id)}', this.checked)" class="rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                  </td>
                  <td class="py-3 px-3 font-bold text-slate-900 tabular-nums">${esc(o.id)}</td>
                  <td class="py-3 px-3">
                    <div class="flex items-center gap-2">
                      <img src="${o.assigneeAvatar}" onerror="imgFallback(this, '${esc(o.assignedTo)}')" class="w-6 h-6 rounded-full object-cover" />
                      <span class="font-medium text-slate-800">${esc(o.assignedTo)}</span>
                    </div>
                  </td>
                  <td class="py-3 px-3 text-slate-600 max-w-[200px] truncate" title="${esc(o.address)}">${esc(o.address)}</td>
                  <td class="py-3 px-3 text-slate-700 tabular-nums font-medium">${esc(o.eta)}</td>
                  <td class="py-3 px-3" onclick="event.stopPropagation()">
                    <button onclick="cycleOrderStatus('${esc(o.id)}')" title="Click to change status" class="px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${STATUS_STYLES[o.status] || STATUS_STYLES.Created}">${esc(o.status)}</button>
                  </td>
                  <td class="py-3 px-4 text-right" onclick="event.stopPropagation()">
                    <div class="inline-flex items-center gap-1">
                      <button onclick="openOrderModal('${esc(o.id)}')" title="Edit" class="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                      <button onclick="confirmDelete('orders', '${esc(o.id)}')" title="Delete" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
        ${renderPaginationBar("orders", start + 1, Math.min(start + ts.perPage, total), total, ts.page, totalPages, ts.perPage)}
      `}
    </div>
  `;
}

function setOrderStatusTab(tab) {
  ui.orderStatusFilter = tab;
  ui.tableState.orders.page = 1;
  renderCurrentView(false);
}

function setOrdersMode(mode) {
  ui.ordersMode = mode;
  renderCurrentView(false);
}

function selectOrder(id) {
  ui.selectedOrderId = id;
  ui.detailPanelOpen = true;
  if (ui.currentView === "orders") {
    document.getElementById("detail-panel")?.classList.add("lg:flex");
  }
  renderCurrentView(false);
  // On mobile/tablet (<1024px), open slide-over drawer
  if (window.innerWidth < 1024) {
    const drawer = document.getElementById("mobile-detail-drawer");
    const content = document.getElementById("mobile-detail-content");
    if (drawer && content) {
      drawer.classList.remove("hidden");
      renderDetailPanelInto(content, "mobile");
    }
  }
}

function closeDetailPanel() {
  ui.detailPanelOpen = false;
  document.getElementById("detail-panel")?.classList.remove("lg:flex");
  closeMobileDetailDrawer();
}

function closeMobileDetailDrawer() {
  const drawer = document.getElementById("mobile-detail-drawer");
  if (drawer) drawer.classList.add("hidden");
}

function renderDetailPanel() {
  const dp = document.getElementById("detail-panel");
  if (!dp || !ui.detailPanelOpen) return;
  renderDetailPanelInto(dp, "desktop");
}

function renderDetailPanelInto(targetEl, suffix) {
  const order = appState.orders.find(o => o.id === ui.selectedOrderId) || appState.orders[0];
  if (!order) {
    targetEl.innerHTML = `<div class="p-8 text-center text-xs text-slate-400">Select an order to inspect live telemetry.</div>`;
    return;
  }
  ui.selectedOrderId = order.id;
  const stageIndex = Math.max(0, ORDER_STATUSES.indexOf(order.status));
  const fillPct = Math.round((stageIndex / (ORDER_STATUSES.length - 1)) * 100);
  const badgeCls = STATUS_STYLES[order.status] || STATUS_STYLES.Created;
  const filledDots = Math.max(0, 5 - Math.min(5, order.stopsRemaining));

  targetEl.innerHTML = `
    <!-- Sticky Detail Header -->
    <div class="sticky top-0 z-20 h-16 bg-white border-b border-slate-200/80 px-5 flex items-center justify-between shrink-0">
      <h2 class="text-[17px] font-bold tracking-tight text-slate-900 tabular-nums">Shipment ${esc(order.id)}</h2>
      <div class="flex items-center gap-1.5">
        <button onclick="openOrderModal('${esc(order.id)}')" title="Edit Shipment" class="w-8 h-8 rounded-full border border-slate-200 hover:border-brand-400 hover:bg-brand-50 text-slate-500 hover:text-brand-600 flex items-center justify-center transition-colors">
          <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
        </button>
        <button onclick="confirmDelete('orders', '${esc(order.id)}')" title="Delete Shipment" class="w-8 h-8 rounded-full border border-slate-200 hover:border-rose-300 hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center transition-colors">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
        </button>
        <button onclick="closeDetailPanel()" title="Close Panel (Esc)" class="w-8 h-8 rounded-full border border-slate-200 hover:bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center transition-colors">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>
    </div>

    <!-- Scrollable Detail Content -->
    <div class="flex-1 overflow-y-auto p-4 space-y-3.5 bg-[#FAFBFD]">
      <!-- Top Summary Card (1:1 Clone) -->
      <div class="bg-white rounded-xl border border-slate-200/85 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div class="flex items-center justify-between mb-3.5">
          <div class="flex items-center gap-1.5">
            <span class="text-[15px] font-bold text-slate-900 tabular-nums">${esc(order.id)}</span>
            <button onclick="copyTextToClipboard('${esc(order.id)}')" title="Copy Shipment ID" class="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-brand-600 transition-colors">
              <i data-lucide="copy" class="w-3.5 h-3.5"></i>
            </button>
          </div>
          <button onclick="cycleOrderStatus('${esc(order.id)}')" title="Click to advance status" class="px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer hover:opacity-85 transition-opacity ${badgeCls}">
            ${esc(order.status)}
          </button>
        </div>

        <div class="grid grid-cols-12 gap-2 items-center">
          <div class="col-span-7 space-y-3">
            <div class="grid grid-cols-2 gap-2">
              <div>
                <p class="text-[10px] font-medium text-slate-400">Delivery address</p>
                <p class="text-[11px] font-semibold text-slate-800 leading-snug mt-0.5">${esc(order.address)}</p>
              </div>
              <div>
                <p class="text-[10px] font-medium text-slate-400">ETA</p>
                <p class="text-[11px] font-semibold text-slate-800 tabular-nums mt-0.5">${esc(order.eta)}</p>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1">
              <div>
                <p class="text-[10px] font-medium text-slate-400">Order assigned to</p>
                <div class="flex items-center gap-1.5 mt-1">
                  <img src="${order.assigneeAvatar}" onerror="imgFallback(this, '${esc(order.assignedTo)}')" class="w-5 h-5 rounded-full object-cover ring-1 ring-slate-200" />
                  <span class="text-[11px] font-semibold text-slate-800 truncate">${esc(order.assignedTo)}</span>
                </div>
              </div>
              <div>
                <p class="text-[10px] font-medium text-slate-400">Carrier</p>
                <div class="flex items-center gap-1.5 mt-1">
                  <span class="w-4 h-4 rounded-full bg-brand-600 text-white flex items-center justify-center shrink-0">
                    <i data-lucide="shield" class="w-2.5 h-2.5"></i>
                  </span>
                  <span class="text-[11px] font-semibold text-slate-800 truncate">${esc(order.carrier)}</span>
                </div>
              </div>
            </div>
          </div>
          <div class="col-span-5 flex items-center justify-end">
            <img src="${getVehicleImage(order.vehicleType)}" alt="${esc(order.truckId)}" onerror="imgFallback(this, 'TR')" class="w-full max-w-[155px] h-[94px] object-contain mix-blend-multiply" />
          </div>
        </div>

        <!-- Interactive 6-Stage Shipment Stepper -->
        <div class="mt-4 pt-3 border-t border-slate-100">
          <div class="relative h-2 flex items-center">
            <div class="w-full h-[2.5px] bg-slate-200 rounded-full"></div>
            <div class="absolute left-0 h-[2.5px] bg-brand-600 rounded-full transition-all duration-300" style="width:${fillPct}%"></div>
            <div class="absolute w-2.5 h-2.5 rounded-full bg-brand-600 ring-4 ring-brand-100 transition-all duration-300" style="left:calc(${fillPct}% - 5px)"></div>
          </div>
          <div class="grid grid-cols-6 gap-0.5 mt-2">
            ${ORDER_STATUSES.map((st, idx) => {
              const isCurrent = idx === stageIndex;
              const isPast = idx < stageIndex;
              return `
                <button onclick="setSpecificOrderStatus('${esc(order.id)}', '${st}')" class="text-[9.5px] leading-tight text-left truncate transition-colors ${isCurrent ? "font-bold text-brand-700" : isPast ? "font-medium text-slate-600 hover:text-brand-600" : "text-slate-400 hover:text-slate-600"}" title="Set status to ${st}">
                  ${esc(st)}
                </button>
              `;
            }).join("")}
          </div>
        </div>
      </div>

      <!-- 2-Column Bento Metrics Grid (1:1 Clone) -->
      <div class="grid grid-cols-2 gap-3.5 items-start">
        <!-- Left Column: Tracking Metrics + Package Details -->
        <div class="space-y-3.5">
          <!-- Tracking Metrics Card -->
          <div class="bg-white rounded-xl border border-slate-200/85 p-3.5">
            <div class="flex items-center justify-between mb-3">
              <span class="text-xs font-semibold text-slate-900">Tracking Metrics</span>
              <button onclick="openOrderModal('${esc(order.id)}')" title="Edit Metrics" class="text-slate-400 hover:text-brand-600"><i data-lucide="more-horizontal" class="w-4 h-4"></i></button>
            </div>

            <div class="flex items-center justify-between gap-2 mb-3">
              <div>
                <p class="text-[10px] text-slate-400 font-medium">Distance traveled</p>
                <p class="text-sm font-bold text-slate-900 tabular-nums mt-0.5">${formatDistance(order.distanceKm)}</p>
              </div>
              <div class="relative w-12 h-12 shrink-0">
                <canvas id="donut-progress-${suffix}"></canvas>
                <span class="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-slate-900 tabular-nums pointer-events-none">${order.progressPct}%</span>
              </div>
            </div>

            <div class="mb-3">
              <p class="text-[10px] text-slate-400 font-medium">Current location</p>
              <div class="flex items-center gap-1 mt-0.5 text-[11px] font-semibold text-slate-800 flex-wrap">
                <span>${esc(order.currentCity)}</span>
                <i data-lucide="arrow-right" class="w-3 h-3 text-brand-600 shrink-0"></i>
                <span class="text-slate-500 font-medium">${esc(order.nextCity)}</span>
              </div>
            </div>

            <div>
              <p class="text-[10px] text-slate-400 font-medium mb-1.5">Stops remaining</p>
              <div class="flex items-center gap-1.5">
                ${[0,1,2,3,4].map(i => `<span class="w-2.5 h-2.5 rounded-full ${i < filledDots ? "bg-brand-600" : "bg-slate-200"}"></span>`).join("")}
                <span class="ml-1 text-xs font-bold text-slate-900 tabular-nums">${order.stopsRemaining}</span>
              </div>
            </div>
          </div>

          <!-- Package Details Card -->
          <div class="bg-white rounded-xl border border-slate-200/85 p-3.5">
            <div class="flex items-center justify-between mb-3">
              <span class="text-xs font-semibold text-slate-900">Package Details</span>
              <button onclick="openOrderModal('${esc(order.id)}')" title="Edit Cargo" class="text-slate-400 hover:text-brand-600"><i data-lucide="more-horizontal" class="w-4 h-4"></i></button>
            </div>

            <div class="flex items-center gap-2 mb-3.5">
              <div class="flex-1 h-2.5 bg-slate-100 rounded-md overflow-hidden">
                <div class="h-full bg-brand-600 rounded-md transition-all duration-500" style="width:${order.capacityPct}%"></div>
              </div>
              <span class="text-[11px] font-bold text-slate-800 tabular-nums">${order.capacityPct}%</span>
            </div>

            <div class="grid grid-cols-2 gap-y-2.5 gap-x-2 mb-3">
              <div>
                <p class="text-[10px] text-slate-400 font-medium">Weight</p>
                <p class="text-xs font-bold text-slate-900 tabular-nums mt-0.5">${Number(order.weightKg).toLocaleString("en-US")} kg</p>
              </div>
              <div>
                <p class="text-[10px] text-slate-400 font-medium">Total volume</p>
                <p class="text-xs font-bold text-slate-900 tabular-nums mt-0.5">${order.volumeM3} m³</p>
              </div>
              <div>
                <p class="text-[10px] text-slate-400 font-medium">Packages</p>
                <p class="text-xs font-bold text-slate-900 tabular-nums mt-0.5">${order.packages} cartons</p>
              </div>
              <div>
                <p class="text-[10px] text-slate-400 font-medium">Pallets</p>
                <p class="text-xs font-bold text-slate-900 tabular-nums mt-0.5">${order.pallets}</p>
              </div>
            </div>

            <div class="pt-2 border-t border-slate-100">
              <p class="text-[10px] text-slate-400 font-medium">Cargo type</p>
              <p class="text-[11px] font-semibold text-slate-800 mt-0.5">${esc(order.cargoType)}</p>
            </div>
          </div>
        </div>

        <!-- Right Column: Live Map Preview + Truck Performance Card -->
        <div class="space-y-3.5">
          <!-- Map Preview Card -->
          <div class="relative rounded-xl border border-slate-200/85 overflow-hidden bg-slate-100 h-[118px]">
            <div id="mini-map-${suffix}" class="w-full h-full"></div>
            <div class="mini-map-overlay absolute inset-0 bg-slate-900/5 flex items-center justify-center z-[400]">
              <button onclick="openFullMapModal('${esc(order.id)}')" class="mini-map-btn px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-lg transition-colors">
                <i data-lucide="map" class="w-3.5 h-3.5"></i> Map View
              </button>
            </div>
          </div>

          <!-- Truck Performance Card (1:1 Clone) -->
          <div class="bg-white rounded-xl border border-slate-200/85 p-3.5">
            <div class="flex items-center justify-between mb-1.5">
              <span class="text-xs font-bold text-slate-900">${esc(order.truckId)}</span>
              <button onclick="switchView('fleet')" title="View Fleet" class="text-slate-400 hover:text-brand-600"><i data-lucide="more-horizontal" class="w-4 h-4"></i></button>
            </div>
            <p class="text-[10px] text-slate-400 font-medium mb-2">Total Performance (last 30 days)</p>

            <!-- 30-Day Mini Bar Chart + Score -->
            <div class="flex items-end gap-2 mb-3.5 w-full overflow-hidden">
              <div class="relative flex-1 min-w-0 h-[42px] overflow-hidden">
                <canvas id="truck-bars-${suffix}"></canvas>
              </div>
              <span class="text-xs font-bold text-slate-900 tabular-nums leading-none pb-0.5 shrink-0">${order.perfScore}%</span>
            </div>

            <!-- Key-Value Performance Stats -->
            <div class="space-y-2 text-[11px] pb-3 border-b border-slate-100">
              <div class="flex items-center justify-between"><span class="text-slate-500">Complaints</span><span class="font-bold text-slate-900 tabular-nums">${order.complaints}</span></div>
              <div class="flex items-center justify-between"><span class="text-slate-500">Return rate</span><span class="font-bold text-slate-900 tabular-nums">${order.returnRate}%</span></div>
              <div class="flex items-center justify-between"><span class="text-slate-500">On-time rate</span><span class="font-bold text-slate-900 tabular-nums">${order.onTimeRate}%</span></div>
              <div class="flex items-center justify-between"><span class="text-slate-500">Completed deliveries</span><span class="font-bold text-slate-900 tabular-nums">${order.completedDeliveries}</span></div>
              <div class="flex items-center justify-between"><span class="text-slate-500">Average delay</span><span class="font-bold text-slate-900 tabular-nums">${order.avgDelayMin} min</span></div>
            </div>

            <!-- Driver Footer -->
            <div class="pt-3 flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <img src="${order.driverAvatar}" alt="${esc(order.driverName)}" onerror="imgFallback(this, '${esc(order.driverName)}')" class="w-8 h-8 rounded-full object-cover ring-1 ring-slate-200 shrink-0" />
                <div class="min-w-0">
                  <p class="text-[11px] font-bold text-slate-900 truncate">${esc(order.driverName)}</p>
                  <p class="text-[10px] text-slate-400">Driver</p>
                </div>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button onclick="showToast('Calling ${esc(order.driverName)} (${esc(order.driverPhone)})...', 'info')" title="Call Driver" class="w-7 h-7 rounded-lg hover:bg-brand-50 text-slate-500 hover:text-brand-600 flex items-center justify-center transition-colors">
                  <i data-lucide="phone-call" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="openContactDriverModal('${esc(order.id)}')" title="Message Driver" class="w-7 h-7 rounded-lg hover:bg-brand-50 text-slate-500 hover:text-brand-600 flex items-center justify-center transition-colors">
                  <i data-lucide="mail" class="w-3.5 h-3.5"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  refreshIcons();

  // Mount Chart.js Radial Donut & 30-Day Bar Chart + Mini Leaflet Map
  setTimeout(() => {
    mountDetailCharts(order, suffix);
    mountMiniMap(order, suffix);
  }, 20);
}

function mountDetailCharts(order, suffix) {
  // 1. Radial Progress Donut
  const donutEl = document.getElementById(`donut-progress-${suffix}`);
  if (donutEl) {
    destroyChart(`donut-${suffix}`);
    chartRegistry[`donut-${suffix}`] = new Chart(donutEl, {
      type: "doughnut",
      data: {
        labels: ["Completed", "Remaining"],
        datasets: [{
          data: [order.progressPct, Math.max(0, 100 - order.progressPct)],
          backgroundColor: ["#4F46E5", "#E2E8F0"],
          borderWidth: 0,
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "76%",
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: true,
            callbacks: { label: ctx => `${ctx.label}: ${ctx.raw}%` }
          }
        }
      }
    });
  }

  // 2. 30-Day Truck Performance Vertical Bar Chart
  const barEl = document.getElementById(`truck-bars-${suffix}`);
  if (barEl) {
    destroyChart(`truck-bars-${suffix}`);
    const scores = order.perf30d || Array.from({ length: 30 }, (_, i) => 70 + (i % 22));
    const bgColors = scores.map((_, idx) => idx === scores.length - 1 ? "#4F46E5" : "#E2E8F0");
    chartRegistry[`truck-bars-${suffix}`] = new Chart(barEl, {
      type: "bar",
      data: {
        labels: scores.map((_, i) => `Day ${i + 1}`),
        datasets: [{
          label: "Score",
          data: scores,
          backgroundColor: bgColors,
          hoverBackgroundColor: "#F59E0B",
          borderRadius: 2,
          barPercentage: 0.72,
          categoryPercentage: 0.9
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { display: false },
          y: { display: false, min: 0, max: 100 }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#0F172A",
            padding: 8,
            displayColors: false,
            callbacks: { label: ctx => `Performance: ${ctx.raw}%` }
          }
        }
      }
    });
  }
}

function mountMiniMap(order, suffix) {
  const mapEl = document.getElementById(`mini-map-${suffix}`);
  if (!mapEl) return;
  if (miniMapInstance) {
    try { miniMapInstance.remove(); } catch (e) {}
    miniMapInstance = null;
  }
  const curCoord = CITY_COORDS[order.currentCity] || [41.4995, -81.6954];
  const nextCoord = CITY_COORDS[order.nextCity] || [42.8833, -78.8833];
  try {
    miniMapInstance = L.map(mapEl, {
      zoomControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false
    }).setView(curCoord, 6);

    L.tileLayer("https://services.arcgisonline.com/arcgis/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Tiles &copy; Esri",
      maxZoom: 18
    }).addTo(miniMapInstance);

    L.polyline([curCoord, nextCoord], { color: "#4F46E5", weight: 3, dashArray: "5,5" }).addTo(miniMapInstance);
    L.circleMarker(curCoord, { radius: 5, color: "#4F46E5", fillColor: "#F59E0B", fillOpacity: 1, weight: 2 }).addTo(miniMapInstance);
    miniMapInstance.fitBounds([curCoord, nextCoord], { padding: [18, 18], maxZoom: 7 });
  } catch (e) {}
}

// =========================================================================
// 6. OVERVIEW DASHBOARD VIEW (KPIs + MULTI-SERIES CHARTS + CROSS-FILTER)
// =========================================================================
function renderOverviewView(container, animate) {
  const orders = appState.orders;
  const activeCount = orders.filter(o => ["In Transit", "Out for Delivery", "Assigned"].includes(o.status)).length;
  const avgOnTime = orders.length ? Math.round(orders.reduce((s, o) => s + o.onTimeRate, 0) / orders.length) : 0;
  const totalFreight = orders.reduce((s, o) => s + (Number(o.freightValue) || 0), 0);
  const activeFleet = appState.fleet.filter(f => f.status === "Active").length;

  container.innerHTML = `
    <div class="p-4 lg:p-6 space-y-5 ${animate ? "animate-view" : ""}">
      <!-- 4 Animated KPI Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        ${renderKpiCard("Active Shipments", activeCount, "", "", "+12.4% vs last week", "truck", "brand")}
        ${renderKpiCard("On-Time Rate", avgOnTime, "", "%", "+2.1% above SLA", "clock", "emerald")}
        ${renderKpiCard("Active Fleet Units", activeFleet, "", `/${appState.fleet.length}`, "High utilization", "package", "amber")}
        ${renderKpiCard("Freight Revenue", totalFreight, "$", "", "Synced with Orders", "circle-dollar-sign", "indigo")}
      </div>

      <!-- Charts Row -->
      <div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div class="xl:col-span-2 bg-white rounded-xl border border-slate-200/85 p-5">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 class="text-sm font-bold text-slate-900">Shipment Volume &amp; On-Time Trend</h3>
              <p class="text-[11px] text-slate-500">Click legend items to toggle series visibility</p>
            </div>
            <div class="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              ${["7D", "30D", "1Y"].map(tf => `
                <button onclick="setChartTimeframe('${tf}')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${ui.chartTimeframe === tf ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}">${tf}</button>
              `).join("")}
            </div>
          </div>
          <div class="relative h-64">
            <canvas id="overview-trend-chart"></canvas>
          </div>
        </div>

        <div class="bg-white rounded-xl border border-slate-200/85 p-5">
          <div class="mb-4">
            <h3 class="text-sm font-bold text-slate-900">Orders by Status</h3>
            <p class="text-[11px] text-slate-500">Click any slice to filter Orders view</p>
          </div>
          <div class="relative h-64">
            <canvas id="overview-status-chart"></canvas>
          </div>
        </div>
      </div>

      <!-- Interactive Recent Shipments Table -->
      <div>
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-sm font-bold text-slate-900">Live Shipment Queue</h3>
          <button onclick="switchView('orders')" class="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1">
            Open Full Orders <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
          </button>
        </div>
        ${renderOrdersTableHTML(getFilteredOrders())}
      </div>
    </div>
  `;

  setTimeout(() => mountOverviewCharts(), 20);
}

function setChartTimeframe(tf) {
  ui.chartTimeframe = tf;
  renderCurrentView(false);
}

function mountOverviewCharts() {
  const trendEl = document.getElementById("overview-trend-chart");
  if (trendEl) {
    destroyChart("overview-trend");
    const ctx = trendEl.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 250);
    grad.addColorStop(0, "rgba(79, 70, 229, 0.22)");
    grad.addColorStop(1, "rgba(79, 70, 229, 0.0)");

    const sets = {
      "7D": { labels: ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"], vol: [32,41,38,49,54,46,52], ontime: [30,39,36,47,51,44,50] },
      "30D": { labels: ["W1","W2","W3","W4","W5","W6"], vol: [145,168,162,194,210,228], ontime: [138,159,154,185,199,218] },
      "1Y": { labels: ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"], vol: [410,440,485,510,560,590,615,640,680,710,735,780], ontime: [388,415,460,485,532,562,588,612,652,681,705,752] }
    };
    const d = sets[ui.chartTimeframe] || sets["30D"];
    const boost = appState.orders.length;

    chartRegistry["overview-trend"] = new Chart(trendEl, {
      type: "line",
      data: {
        labels: d.labels,
        datasets: [
          {
            label: "Total Shipments",
            data: d.vol.map((v, i) => i === d.vol.length - 1 ? v + boost : v),
            borderColor: "#4F46E5",
            backgroundColor: grad,
            fill: true,
            tension: 0.38,
            borderWidth: 2.5,
            pointRadius: 3.5,
            pointHoverRadius: 6,
            pointBackgroundColor: "#4F46E5"
          },
          {
            label: "On-Time Deliveries",
            data: d.ontime.map((v, i) => i === d.ontime.length - 1 ? v + Math.max(0, boost - 1) : v),
            borderColor: "#F59E0B",
            backgroundColor: "transparent",
            tension: 0.38,
            borderWidth: 2.2,
            borderDash: [5, 4],
            pointRadius: 3,
            pointHoverRadius: 5,
            pointBackgroundColor: "#F59E0B"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#64748B", font: { size: 11 } } },
          y: { grid: { color: "#F1F5F9" }, ticks: { color: "#64748B", font: { size: 11 } } }
        },
        plugins: {
          legend: { position: "top", align: "end", labels: { boxWidth: 10, usePointStyle: true, font: { size: 11 } } },
          tooltip: { backgroundColor: "#0F172A", padding: 10, cornerRadius: 8 }
        }
      }
    });
  }

  const statusEl = document.getElementById("overview-status-chart");
  if (statusEl) {
    destroyChart("overview-status");
    const labels = ORDER_STATUSES;
    const data = labels.map(st => appState.orders.filter(o => o.status === st).length);
    chartRegistry["overview-status"] = new Chart(statusEl, {
      type: "doughnut",
      data: {
        labels,
        datasets: [{
          data,
          backgroundColor: ["#94A3B8", "#14B8A6", "#F59E0B", "#4F46E5", "#84CC16", "#10B981"],
          borderWidth: 2,
          borderColor: "#FFFFFF"
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "66%",
        onClick: (_, elements) => {
          if (elements && elements.length > 0) {
            const idx = elements[0].index;
            ui.orderStatusFilter = labels[idx];
            switchView("orders");
            showToast(`Filtered Orders by "${labels[idx]}"`, "info");
          }
        },
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 9, usePointStyle: true, padding: 12, font: { size: 11 } } },
          tooltip: { backgroundColor: "#0F172A", padding: 10 }
        }
      }
    });
  }
}

// =========================================================================
// 7. DOCUMENTS / MANIFESTS VIEW (CHART + FULL INTERACTIVE TABLE + CRUD)
// =========================================================================
function renderDocumentsView(container, animate) {
  const ts = ui.tableState.documents;
  let rows = appState.documents.slice();
  if (ts.statusFilter !== "All") rows = rows.filter(d => d.status === ts.statusFilter);
  if (ui.searchQuery) {
    const q = ui.searchQuery;
    rows = rows.filter(d => d.id.toLowerCase().includes(q) || d.orderId.toLowerCase().includes(q) || d.type.toLowerCase().includes(q) || d.carrier.toLowerCase().includes(q));
  }
  rows.sort((a, b) => {
    const cmp = String(a[ts.sortCol] || "").localeCompare(String(b[ts.sortCol] || ""));
    return ts.sortDir === "asc" ? cmp : -cmp;
  });
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / ts.perPage));
  if (ts.page > totalPages) ts.page = totalPages;
  const start = (ts.page - 1) * ts.perPage;
  const pageRows = rows.slice(start, start + ts.perPage);
  const allChecked = pageRows.length > 0 && pageRows.every(r => ts.selected.includes(r.id));

  const verifiedCount = appState.documents.filter(d => d.status === "Verified").length;
  const pendingCount = appState.documents.filter(d => d.status !== "Verified").length;

  container.innerHTML = `
    <div class="p-4 lg:p-6 space-y-5 ${animate ? "animate-view" : ""}">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        ${renderKpiCard("Total Manifests & Docs", appState.documents.length, "", "", "Synced with Orders", "file-text", "brand")}
        ${renderKpiCard("Verified Compliance", verifiedCount, "", "", "Ready for customs", "check-circle-2", "emerald")}
        ${renderKpiCard("Pending / Action Needed", pendingCount, "", "", "Requires review", "alert-triangle", "amber")}
      </div>

      <div class="bg-white rounded-xl border border-slate-200/85 p-5">
        <h3 class="text-sm font-bold text-slate-900 mb-3">Documents by Category</h3>
        <div class="relative h-52"><canvas id="docs-bar-chart"></canvas></div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200/85 overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            ${["All", "Verified", "Pending Review", "Action Needed"].map(st => `
              <button onclick="setTableStatusFilter('documents', '${st}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${ts.statusFilter === st ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}">${st}</button>
            `).join("")}
          </div>
          ${ts.selected.length > 0 ? `<button onclick="bulkDeleteItems('documents')" class="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700">Delete Selected (${ts.selected.length})</button>` : ""}
        </div>
        ${total === 0 ? renderEmptyState("No documents found", "Reset filters or create a new shipping manifest.") : `
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr class="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th class="py-3 pl-4 pr-2 w-9"><input type="checkbox" ${allChecked ? "checked" : ""} onchange="toggleSelectAll('documents', this.checked)" class="rounded border-slate-300 text-brand-600" /></th>
                  ${renderSortTh("documents", "id", "Doc ID")}
                  ${renderSortTh("documents", "type", "Document Type")}
                  ${renderSortTh("documents", "orderId", "Order")}
                  ${renderSortTh("documents", "carrier", "Carrier")}
                  ${renderSortTh("documents", "status", "Status")}
                  <th class="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 text-xs">
                ${pageRows.map(d => `
                  <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3 pl-4 pr-2"><input type="checkbox" ${ts.selected.includes(d.id) ? "checked" : ""} onchange="toggleRowSelect('documents', '${esc(d.id)}', this.checked)" class="rounded border-slate-300 text-brand-600" /></td>
                    <td class="py-3 px-3 font-bold text-slate-900 tabular-nums">${esc(d.id)}</td>
                    <td class="py-3 px-3 font-medium text-slate-800">${esc(d.type)} <span class="text-slate-400 ml-1">(${esc(d.size)})</span></td>
                    <td class="py-3 px-3 font-semibold text-brand-600 tabular-nums">${esc(d.orderId)}</td>
                    <td class="py-3 px-3 text-slate-600">${esc(d.carrier)}</td>
                    <td class="py-3 px-3">
                      <button onclick="cycleDocStatus('${esc(d.id)}')" class="px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${d.status === "Verified" ? "bg-emerald-100 text-emerald-800 border-emerald-200" : d.status === "Pending Review" ? "bg-amber-100 text-amber-800 border-amber-200" : "bg-rose-100 text-rose-800 border-rose-200"}">${esc(d.status)}</button>
                    </td>
                    <td class="py-3 px-4 text-right">
                      <button onclick="openDocModal('${esc(d.id)}')" title="Edit" class="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                      <button onclick="confirmDelete('documents', '${esc(d.id)}')" title="Delete" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
          ${renderPaginationBar("documents", start + 1, Math.min(start + ts.perPage, total), total, ts.page, totalPages, ts.perPage)}
        `}
      </div>
    </div>
  `;

  setTimeout(() => {
    const el = document.getElementById("docs-bar-chart");
    if (!el) return;
    destroyChart("docs-bar");
    const types = ["Bill of Lading", "Cold-Chain Manifest", "Customs Clearance", "Proof of Delivery", "Cargo Insurance Cert"];
    const counts = types.map(t => appState.documents.filter(d => d.type === t).length);
    chartRegistry["docs-bar"] = new Chart(el, {
      type: "bar",
      data: {
        labels: types,
        datasets: [{ label: "Documents", data: counts, backgroundColor: "#4F46E5", hoverBackgroundColor: "#F59E0B", borderRadius: 6, barThickness: 32 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { stepSize: 1 }, grid: { color: "#F1F5F9" } } },
        plugins: { legend: { display: false }, tooltip: { backgroundColor: "#0F172A" } }
      }
    });
  }, 20);
}

// =========================================================================
// 8. FLEET & VEHICLES VIEW (HD VEHICLE CARDS + CHART + CRUD TABLE)
// =========================================================================
function renderFleetView(container, animate) {
  const ts = ui.tableState.fleet;
  let rows = appState.fleet.slice();
  if (ts.statusFilter !== "All") rows = rows.filter(f => f.status === ts.statusFilter);
  if (ui.searchQuery) {
    const q = ui.searchQuery;
    rows = rows.filter(f => f.id.toLowerCase().includes(q) || f.model.toLowerCase().includes(q) || f.driver.toLowerCase().includes(q) || f.hub.toLowerCase().includes(q));
  }
  rows.sort((a, b) => {
    const av = a[ts.sortCol] ?? "";
    const bv = b[ts.sortCol] ?? "";
    const cmp = typeof av === "number" ? av - bv : String(av).localeCompare(String(bv));
    return ts.sortDir === "asc" ? cmp : -cmp;
  });
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / ts.perPage));
  if (ts.page > totalPages) ts.page = totalPages;
  const start = (ts.page - 1) * ts.perPage;
  const pageRows = rows.slice(start, start + ts.perPage);
  const allChecked = pageRows.length > 0 && pageRows.every(r => ts.selected.includes(r.id));

  container.innerHTML = `
    <div class="p-4 lg:p-6 space-y-5 ${animate ? "animate-view" : ""}">
      <div class="bg-white rounded-xl border border-slate-200/85 p-5">
        <h3 class="text-sm font-bold text-slate-900 mb-3">Fleet On-Time Performance by Vehicle (%)</h3>
        <div class="relative h-56"><canvas id="fleet-perf-chart"></canvas></div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200/85 overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            ${["All", "Active", "Available", "Maintenance"].map(st => `
              <button onclick="setTableStatusFilter('fleet', '${st}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${ts.statusFilter === st ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}">${st}</button>
            `).join("")}
          </div>
          ${ts.selected.length > 0 ? `<button onclick="bulkDeleteItems('fleet')" class="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700">Delete Selected (${ts.selected.length})</button>` : ""}
        </div>
        ${total === 0 ? renderEmptyState("No vehicles match your filter", "Reset filters or register a new fleet unit.") : `
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr class="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th class="py-3 pl-4 pr-2 w-9"><input type="checkbox" ${allChecked ? "checked" : ""} onchange="toggleSelectAll('fleet', this.checked)" class="rounded border-slate-300 text-brand-600" /></th>
                  ${renderSortTh("fleet", "id", "Vehicle")}
                  ${renderSortTh("fleet", "driver", "Driver")}
                  ${renderSortTh("fleet", "hub", "Current Hub")}
                  ${renderSortTh("fleet", "onTimeRate", "On-Time")}
                  ${renderSortTh("fleet", "status", "Status")}
                  <th class="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 text-xs">
                ${pageRows.map(f => `
                  <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3 pl-4 pr-2"><input type="checkbox" ${ts.selected.includes(f.id) ? "checked" : ""} onchange="toggleRowSelect('fleet', '${esc(f.id)}', this.checked)" class="rounded border-slate-300 text-brand-600" /></td>
                    <td class="py-3 px-3">
                      <div class="flex items-center gap-3">
                        <img src="${getVehicleImage(f.type)}" onerror="imgFallback(this, 'TR')" class="w-12 h-8 object-contain mix-blend-multiply shrink-0" />
                        <div>
                          <p class="font-bold text-slate-900">${esc(f.id)}</p>
                          <p class="text-[11px] text-slate-500">${esc(f.model)}</p>
                        </div>
                      </div>
                    </td>
                    <td class="py-3 px-3 font-medium text-slate-800">${esc(f.driver)}</td>
                    <td class="py-3 px-3 text-slate-600">${esc(f.hub)}</td>
                    <td class="py-3 px-3 font-bold text-slate-900 tabular-nums">${f.onTimeRate}%</td>
                    <td class="py-3 px-3">
                      <button onclick="cycleFleetStatus('${esc(f.id)}')" class="px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${f.status === "Active" ? "bg-emerald-100 text-emerald-800 border-emerald-200" : f.status === "Available" ? "bg-brand-100 text-brand-700 border-brand-200" : "bg-amber-100 text-amber-800 border-amber-200"}">${esc(f.status)}</button>
                    </td>
                    <td class="py-3 px-4 text-right">
                      <button onclick="openFleetModal('${esc(f.id)}')" title="Edit" class="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                      <button onclick="confirmDelete('fleet', '${esc(f.id)}')" title="Delete" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
          ${renderPaginationBar("fleet", start + 1, Math.min(start + ts.perPage, total), total, ts.page, totalPages, ts.perPage)}
        `}
      </div>
    </div>
  `;

  setTimeout(() => {
    const el = document.getElementById("fleet-perf-chart");
    if (!el) return;
    destroyChart("fleet-perf");
    chartRegistry["fleet-perf"] = new Chart(el, {
      type: "bar",
      data: {
        labels: appState.fleet.map(f => f.id),
        datasets: [{
          label: "On-Time Rate (%)",
          data: appState.fleet.map(f => f.onTimeRate),
          backgroundColor: appState.fleet.map(f => f.status === "Maintenance" ? "#F59E0B" : "#4F46E5"),
          borderRadius: 6,
          barThickness: 34
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { grid: { display: false } }, y: { min: 70, max: 100, grid: { color: "#F1F5F9" } } },
        plugins: { legend: { display: false }, tooltip: { backgroundColor: "#0F172A" } }
      }
    });
  }, 20);
}

// =========================================================================
// 9. BILLING & INVOICES VIEW (REVENUE CHART + INTERACTIVE CRUD TABLE)
// =========================================================================
function renderBillingView(container, animate) {
  const ts = ui.tableState.billing;
  let rows = appState.invoices.slice();
  if (ts.statusFilter !== "All") rows = rows.filter(inv => inv.status === ts.statusFilter);
  if (ui.searchQuery) {
    const q = ui.searchQuery;
    rows = rows.filter(inv => inv.id.toLowerCase().includes(q) || inv.client.toLowerCase().includes(q) || inv.orderId.toLowerCase().includes(q));
  }
  rows.sort((a, b) => {
    const av = a[ts.sortCol] ?? "";
    const bv = b[ts.sortCol] ?? "";
    const cmp = typeof av === "number" ? av - bv : String(av).localeCompare(String(bv));
    return ts.sortDir === "asc" ? cmp : -cmp;
  });
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / ts.perPage));
  if (ts.page > totalPages) ts.page = totalPages;
  const start = (ts.page - 1) * ts.perPage;
  const pageRows = rows.slice(start, start + ts.perPage);
  const allChecked = pageRows.length > 0 && pageRows.every(r => ts.selected.includes(r.id));

  const paidSum = appState.invoices.filter(i => i.status === "Paid").reduce((s, i) => s + Number(i.amount), 0);
  const pendingSum = appState.invoices.filter(i => i.status === "Pending").reduce((s, i) => s + Number(i.amount), 0);
  const overdueSum = appState.invoices.filter(i => i.status === "Overdue").reduce((s, i) => s + Number(i.amount), 0);

  container.innerHTML = `
    <div class="p-4 lg:p-6 space-y-5 ${animate ? "animate-view" : ""}">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        ${renderKpiCard("Collected Revenue", paidSum, "$", "", "Settled invoices", "check-circle-2", "emerald")}
        ${renderKpiCard("Pending Receivables", pendingSum, "$", "", "Awaiting ACH wire", "clock", "brand")}
        ${renderKpiCard("Overdue Balance", overdueSum, "$", "", "Requires follow-up", "alert-triangle", "amber")}
      </div>

      <div class="bg-white rounded-xl border border-slate-200/85 p-5">
        <h3 class="text-sm font-bold text-slate-900 mb-3">Revenue vs. Operating Cost</h3>
        <div class="relative h-56"><canvas id="billing-rev-chart"></canvas></div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200/85 overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            ${["All", "Paid", "Pending", "Overdue"].map(st => `
              <button onclick="setTableStatusFilter('billing', '${st}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${ts.statusFilter === st ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}">${st}</button>
            `).join("")}
          </div>
          ${ts.selected.length > 0 ? `<button onclick="bulkDeleteItems('billing')" class="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700">Delete Selected (${ts.selected.length})</button>` : ""}
        </div>
        ${total === 0 ? renderEmptyState("No invoices match your filter", "Reset filters or create a new client invoice.") : `
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[660px]">
              <thead>
                <tr class="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th class="py-3 pl-4 pr-2 w-9"><input type="checkbox" ${allChecked ? "checked" : ""} onchange="toggleSelectAll('billing', this.checked)" class="rounded border-slate-300 text-brand-600" /></th>
                  ${renderSortTh("billing", "id", "Invoice ID")}
                  ${renderSortTh("billing", "client", "Client")}
                  ${renderSortTh("billing", "orderId", "Order")}
                  ${renderSortTh("billing", "amount", "Amount")}
                  ${renderSortTh("billing", "status", "Status")}
                  <th class="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 text-xs">
                ${pageRows.map(inv => `
                  <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3 pl-4 pr-2"><input type="checkbox" ${ts.selected.includes(inv.id) ? "checked" : ""} onchange="toggleRowSelect('billing', '${esc(inv.id)}', this.checked)" class="rounded border-slate-300 text-brand-600" /></td>
                    <td class="py-3 px-3 font-bold text-slate-900 tabular-nums">${esc(inv.id)}</td>
                    <td class="py-3 px-3 font-medium text-slate-800">${esc(inv.client)}</td>
                    <td class="py-3 px-3 font-semibold text-brand-600 tabular-nums">${esc(inv.orderId)}</td>
                    <td class="py-3 px-3 font-bold text-slate-900 tabular-nums">${formatCurrency(inv.amount)}</td>
                    <td class="py-3 px-3">
                      <button onclick="cycleInvoiceStatus('${esc(inv.id)}')" class="px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${inv.status === "Paid" ? "bg-emerald-100 text-emerald-800 border-emerald-200" : inv.status === "Pending" ? "bg-amber-100 text-amber-800 border-amber-200" : "bg-rose-100 text-rose-800 border-rose-200"}">${esc(inv.status)}</button>
                    </td>
                    <td class="py-3 px-4 text-right">
                      <button onclick="openInvoiceModal('${esc(inv.id)}')" title="Edit" class="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                      <button onclick="confirmDelete('billing', '${esc(inv.id)}')" title="Delete" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
          ${renderPaginationBar("billing", start + 1, Math.min(start + ts.perPage, total), total, ts.page, totalPages, ts.perPage)}
        `}
      </div>
    </div>
  `;

  setTimeout(() => {
    const el = document.getElementById("billing-rev-chart");
    if (!el) return;
    destroyChart("billing-rev");
    chartRegistry["billing-rev"] = new Chart(el, {
      type: "bar",
      data: {
        labels: ["May", "Jun", "Jul", "Aug", "Sep", "Oct"],
        datasets: [
          { label: "Freight Revenue ($)", data: [28400, 31200, 34900, 38100, 39600, paidSum + pendingSum], backgroundColor: "#4F46E5", borderRadius: 6 },
          { label: "Carrier Cost ($)", data: [19200, 20800, 22400, 24100, 25300, Math.round((paidSum + pendingSum) * 0.64)], backgroundColor: "#F59E0B", borderRadius: 6 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { grid: { display: false } }, y: { grid: { color: "#F1F5F9" } } },
        plugins: { legend: { position: "top", align: "end", labels: { usePointStyle: true, boxWidth: 9 } }, tooltip: { backgroundColor: "#0F172A" } }
      }
    });
  }, 20);
}

// =========================================================================
// 10. ANALYTICS & SETTINGS VIEWS
// =========================================================================
function renderAnalyticsView(container, animate) {
  const avgDelay = appState.orders.length ? Math.round(appState.orders.reduce((s, o) => s + o.avgDelayMin, 0) / appState.orders.length) : 0;
  const totalKg = appState.orders.reduce((s, o) => s + Number(o.weightKg), 0);

  container.innerHTML = `
    <div class="p-4 lg:p-6 space-y-5 ${animate ? "animate-view" : ""}">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        ${renderKpiCard("Avg Delivery Delay", avgDelay, "", " min", "Target < 15 min", "clock", "amber")}
        ${renderKpiCard("Total Cargo Handled", totalKg, "", " kg", "Across active orders", "package", "brand")}
        ${renderKpiCard("Active Carriers", 3, "", "", "95.2% SLA avg", "shield", "emerald")}
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="bg-white rounded-xl border border-slate-200/85 p-5">
          <h3 class="text-sm font-bold text-slate-900 mb-3">Cargo Weight by Carrier (kg)</h3>
          <div class="relative h-64"><canvas id="analytics-carrier-chart"></canvas></div>
        </div>
        <div class="bg-white rounded-xl border border-slate-200/85 p-5">
          <h3 class="text-sm font-bold text-slate-900 mb-3">Delay Root Causes</h3>
          <div class="relative h-64"><canvas id="analytics-delay-chart"></canvas></div>
        </div>
      </div>
    </div>
  `;

  setTimeout(() => {
    const c1 = document.getElementById("analytics-carrier-chart");
    if (c1) {
      destroyChart("analytics-carrier");
      const carriers = ["Heroes Fleet Group", "Heroes Express Air", "Heroes ColdChain"];
      const weights = carriers.map(c => appState.orders.filter(o => o.carrier === c).reduce((s, o) => s + Number(o.weightKg), 0));
      chartRegistry["analytics-carrier"] = new Chart(c1, {
        type: "bar",
        data: {
          labels: carriers,
          datasets: [{ label: "Weight (kg)", data: weights, backgroundColor: ["#4F46E5", "#6366F1", "#F59E0B"], borderRadius: 8, barThickness: 42 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { x: { grid: { display: false } }, y: { grid: { color: "#F1F5F9" } } },
          plugins: { legend: { display: false }, tooltip: { backgroundColor: "#0F172A" } }
        }
      });
    }
    const c2 = document.getElementById("analytics-delay-chart");
    if (c2) {
      destroyChart("analytics-delay");
      chartRegistry["analytics-delay"] = new Chart(c2, {
        type: "doughnut",
        data: {
          labels: ["Traffic Congestion", "Weather Conditions", "Dock Queue", "Customs Hold"],
          datasets: [{ data: [42, 24, 21, 13], backgroundColor: ["#4F46E5", "#F59E0B", "#14B8A6", "#94A3B8"], borderColor: "#FFF", borderWidth: 2 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "62%",
          plugins: { legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 9 } }, tooltip: { backgroundColor: "#0F172A" } }
        }
      });
    }
  }, 20);
}

function renderSettingsView(container, animate) {
  const s = appState.settings;
  container.innerHTML = `
    <div class="p-4 lg:p-6 max-w-2xl space-y-5 ${animate ? "animate-view" : ""}">
      <div class="bg-white rounded-xl border border-slate-200/85 p-5 space-y-4">
        <h3 class="text-sm font-bold text-slate-900">Organization &amp; Telemetry Settings</h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Company / Fleet Name</label>
            <input id="set-company" type="text" value="${esc(s.companyName)}" class="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-brand-500" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Dispatch Contact Email</label>
            <input id="set-email" type="email" value="${esc(s.dispatchEmail)}" class="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-brand-500" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Distance Unit</label>
          <select id="set-unit" class="w-full sm:w-48 h-9 px-3 rounded-lg border border-slate-200 text-xs bg-white focus:outline-none focus:border-brand-500">
            <option value="km" ${s.distanceUnit === "km" ? "selected" : ""}>Kilometers (km)</option>
            <option value="mi" ${s.distanceUnit === "mi" ? "selected" : ""}>Miles (mi)</option>
          </select>
        </div>
        <div class="pt-2 flex items-center justify-between border-t border-slate-100">
          <div>
            <p class="text-xs font-semibold text-slate-800">Delay Alert Notifications</p>
            <p class="text-[11px] text-slate-500">Notify dispatch when a truck exceeds 15 min delay</p>
          </div>
          <input id="set-alerts" type="checkbox" ${s.delayAlerts ? "checked" : ""} class="w-4 h-4 rounded text-brand-600 focus:ring-brand-500" />
        </div>
        <div class="pt-3 flex items-center gap-3">
          <button onclick="saveSettingsForm()" class="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition-colors">Save Preferences</button>
          <button onclick="openResetConfirm()" class="px-4 py-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-colors">Reset Data Default</button>
        </div>
      </div>
    </div>
  `;
}

function saveSettingsForm() {
  appState.settings.companyName = (document.getElementById("set-company")?.value || "Heroes Fleet Group").trim();
  appState.settings.dispatchEmail = (document.getElementById("set-email")?.value || "dispatch@heroesfleet.example").trim();
  appState.settings.distanceUnit = document.getElementById("set-unit")?.value || "km";
  appState.settings.delayAlerts = !!document.getElementById("set-alerts")?.checked;
  saveState();
  showToast("Workspace settings saved", "success");
}

// =========================================================================
// 11. SHARED UI HELPERS (KPI Cards, Sort Headers, Pagination, Empty State)
// =========================================================================
function renderKpiCard(title, value, prefix, suffix, sub, icon, tone) {
  const tones = {
    brand: "bg-brand-50 text-brand-600",
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    indigo: "bg-indigo-50 text-indigo-600"
  };
  return `
    <div class="bg-white rounded-xl border border-slate-200/85 p-4 hover:shadow-md transition-shadow">
      <div class="flex items-center justify-between mb-2">
        <span class="text-xs font-medium text-slate-500">${esc(title)}</span>
        <span class="w-8 h-8 rounded-lg flex items-center justify-center ${tones[tone] || tones.brand}">
          <i data-lucide="${icon}" class="w-4 h-4"></i>
        </span>
      </div>
      <p class="text-2xl font-bold text-slate-900 tabular-nums" data-countup="${value}" data-prefix="${esc(prefix)}" data-suffix="${esc(suffix)}">${esc(prefix)}${Number(value).toLocaleString("en-US")}${esc(suffix)}</p>
      <p class="text-[11px] text-slate-500 mt-1">${esc(sub)}</p>
    </div>
  `;
}

function renderSortTh(tableKey, col, label) {
  const ts = ui.tableState[tableKey];
  const active = ts.sortCol === col;
  const icon = active ? (ts.sortDir === "asc" ? "arrow-up" : "arrow-down") : "arrow-up-down";
  return `
    <th onclick="toggleTableSort('${tableKey}', '${col}')" class="py-3 px-3 cursor-pointer hover:text-brand-700 select-none">
      <span class="inline-flex items-center gap-1">${esc(label)} <i data-lucide="${icon}" class="w-3 h-3 ${active ? "text-brand-600" : "text-slate-300"}"></i></span>
    </th>
  `;
}

function renderPaginationBar(tableKey, from, to, total, page, totalPages, perPage) {
  return `
    <div class="px-4 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
      <div class="flex items-center gap-2">
        <span>Showing <strong class="text-slate-800 tabular-nums">${from}–${to}</strong> of <strong class="text-slate-800 tabular-nums">${total}</strong></span>
        <select onchange="changePerPage('${tableKey}', this.value)" class="h-7 px-2 rounded-md border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:border-brand-500">
          ${[5, 8, 12].map(n => `<option value="${n}" ${perPage === n ? "selected" : ""}>${n} / page</option>`).join("")}
        </select>
      </div>
      <div class="flex items-center gap-1">
        <button onclick="changePage('${tableKey}', ${page - 1})" ${page <= 1 ? "disabled" : ""} class="px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-medium">Prev</button>
        <span class="px-2.5 py-1 font-semibold text-slate-800 tabular-nums">${page} / ${totalPages}</span>
        <button onclick="changePage('${tableKey}', ${page + 1})" ${page >= totalPages ? "disabled" : ""} class="px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-medium">Next</button>
      </div>
    </div>
  `;
}

function renderEmptyState(title, desc) {
  return `
    <div class="py-14 px-6 text-center bg-white rounded-xl border border-dashed border-slate-200">
      <div class="w-11 h-11 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mx-auto mb-3">
        <i data-lucide="search-x" class="w-5 h-5"></i>
      </div>
      <p class="text-sm font-bold text-slate-900">${esc(title)}</p>
      <p class="text-xs text-slate-500 mt-1 max-w-xs mx-auto">${esc(desc)}</p>
      <button onclick="resetAllFilters()" class="mt-4 px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition-colors">Reset Filter</button>
    </div>
  `;
}

// Table Interactions
function toggleTableSort(tableKey, col) {
  const ts = ui.tableState[tableKey];
  if (ts.sortCol === col) ts.sortDir = ts.sortDir === "asc" ? "desc" : "asc";
  else { ts.sortCol = col; ts.sortDir = "asc"; }
  renderCurrentView(false);
}

function changePage(tableKey, p) {
  ui.tableState[tableKey].page = Math.max(1, p);
  renderCurrentView(false);
}

function changePerPage(tableKey, val) {
  ui.tableState[tableKey].perPage = Number(val) || 5;
  ui.tableState[tableKey].page = 1;
  renderCurrentView(false);
}

function setTableStatusFilter(tableKey, st) {
  ui.tableState[tableKey].statusFilter = st;
  ui.tableState[tableKey].page = 1;
  ui.tableState[tableKey].selected = [];
  renderCurrentView(false);
}

function toggleRowSelect(tableKey, id, checked) {
  const sel = ui.tableState[tableKey].selected;
  if (checked && !sel.includes(id)) sel.push(id);
  if (!checked) ui.tableState[tableKey].selected = sel.filter(x => x !== id);
  renderCurrentView(false);
}

function toggleSelectAll(tableKey, checked) {
  const listMap = {
    orders: getFilteredOrders(),
    documents: appState.documents,
    fleet: appState.fleet,
    billing: appState.invoices
  };
  const items = listMap[tableKey] || [];
  ui.tableState[tableKey].selected = checked ? items.map(x => x.id) : [];
  renderCurrentView(false);
}

// =========================================================================
// 12. QUICK STATUS CYCLES & BULK ACTIONS
// =========================================================================
function cycleOrderStatus(id) {
  const o = appState.orders.find(x => x.id === id);
  if (!o) return;
  const nextIdx = (ORDER_STATUSES.indexOf(o.status) + 1) % ORDER_STATUSES.length;
  setSpecificOrderStatus(id, ORDER_STATUSES[nextIdx]);
}

function setSpecificOrderStatus(id, newStatus) {
  const o = appState.orders.find(x => x.id === id);
  if (!o) return;
  o.status = newStatus;
  const pctMap = { "Created": 10, "Assigned": 25, "In Transit": 48, "Out for Delivery": 82, "Delivered": 95, "Completed": 100 };
  o.progressPct = pctMap[newStatus] ?? o.progressPct;
  if (newStatus === "Completed" || newStatus === "Delivered") o.stopsRemaining = 0;
  saveState();
  renderCurrentView(false);
  showToast(`${id} updated to ${newStatus}`, "success");
}

function bulkAdvanceOrders() {
  const ids = ui.tableState.orders.selected;
  ids.forEach(id => {
    const o = appState.orders.find(x => x.id === id);
    if (o) {
      const idx = Math.min(ORDER_STATUSES.length - 1, ORDER_STATUSES.indexOf(o.status) + 1);
      o.status = ORDER_STATUSES[idx];
    }
  });
  ui.tableState.orders.selected = [];
  saveState();
  renderCurrentView(false);
  showToast(`Advanced status for ${ids.length} shipment(s)`, "success");
}

function cycleDocStatus(id) {
  const d = appState.documents.find(x => x.id === id);
  if (!d) return;
  const seq = ["Verified", "Pending Review", "Action Needed"];
  d.status = seq[(seq.indexOf(d.status) + 1) % seq.length];
  saveState();
  renderCurrentView(false);
  showToast(`${id} marked as ${d.status}`, "success");
}

function cycleFleetStatus(id) {
  const f = appState.fleet.find(x => x.id === id);
  if (!f) return;
  const seq = ["Active", "Available", "Maintenance"];
  f.status = seq[(seq.indexOf(f.status) + 1) % seq.length];
  saveState();
  renderCurrentView(false);
  showToast(`${id} status changed to ${f.status}`, "success");
}

function cycleInvoiceStatus(id) {
  const inv = appState.invoices.find(x => x.id === id);
  if (!inv) return;
  const seq = ["Paid", "Pending", "Overdue"];
  inv.status = seq[(seq.indexOf(inv.status) + 1) % seq.length];
  saveState();
  renderCurrentView(false);
  showToast(`${id} marked as ${inv.status}`, "success");
}

function bulkDeleteItems(tableKey) {
  const ids = ui.tableState[tableKey].selected.slice();
  if (!ids.length) return;
  openModal(`
    <div class="p-6">
      <h3 class="text-base font-bold text-slate-900">Delete ${ids.length} selected item(s)?</h3>
      <p class="text-xs text-slate-500 mt-1.5">This action will permanently remove the selected records and update all connected charts.</p>
      <div class="mt-5 flex justify-end gap-2">
        <button onclick="closeModal()" class="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button onclick="executeBulkDelete('${tableKey}')" class="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Delete All</button>
      </div>
    </div>
  `);
}

function executeBulkDelete(tableKey) {
  const ids = ui.tableState[tableKey].selected;
  const storeKey = tableKey === "billing" ? "invoices" : tableKey;
  appState[storeKey] = appState[storeKey].filter(item => !ids.includes(item.id));
  ui.tableState[tableKey].selected = [];
  saveState();
  closeModal();
  renderCurrentView(false);
  showToast(`Deleted ${ids.length} item(s)`, "success");
}

// =========================================================================
// 13. MODALS: ORDER CRUD, DOC CRUD, FLEET CRUD, INVOICE CRUD, MAP VIEW
// =========================================================================
function openModal(html) {
  const root = document.getElementById("modal-root");
  const box = document.getElementById("modal-box");
  if (!root || !box) return;
  box.innerHTML = html;
  root.classList.remove("hidden");
  root.classList.add("flex");
  refreshIcons();
}

function closeModal() {
  const root = document.getElementById("modal-root");
  if (root) {
    root.classList.add("hidden");
    root.classList.remove("flex");
  }
  if (modalMapInstance) {
    try { modalMapInstance.remove(); } catch (e) {}
    modalMapInstance = null;
  }
}

function openOrderModal(editId) {
  const existing = editId ? appState.orders.find(o => o.id === editId) : null;
  const isEdit = !!existing;
  const cities = Object.keys(CITY_COORDS);
  openModal(`
    <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">${isEdit ? `Edit Shipment ${esc(existing.id)}` : "Create New Shipment Order"}</h3>
      <button onclick="closeModal()" class="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <form onsubmit="submitOrderForm(event, '${isEdit ? esc(existing.id) : ""}')" class="p-5 overflow-y-auto space-y-3.5 text-xs">
      <div id="order-form-err" class="hidden p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium"></div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Shipment ID *</label>
          <input name="id" type="text" value="${esc(existing?.id || `#HR${Math.floor(50000 + Math.random() * 49999)}`)}" ${isEdit ? "readonly" : ""} class="w-full h-9 px-3 rounded-lg border border-slate-200 ${isEdit ? "bg-slate-50 text-slate-500" : ""} focus:outline-none focus:border-brand-500" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Status</label>
          <select name="status" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-brand-500">
            ${ORDER_STATUSES.map(st => `<option value="${st}" ${(existing?.status || "Created") === st ? "selected" : ""}>${st}</option>`).join("")}
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="block font-semibold text-slate-700 mb-1">Delivery Address *</label>
          <input name="address" type="text" placeholder="e.g. 245 Main Street, Boston, MA 02116" value="${esc(existing?.address || "")}" class="w-full h-9 px-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Assigned Coordinator *</label>
          <input name="assignedTo" type="text" placeholder="e.g. Lisa Collins" value="${esc(existing?.assignedTo || "")}" class="w-full h-9 px-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">ETA *</label>
          <input name="eta" type="text" placeholder="e.g. Oct 08, 2025" value="${esc(existing?.eta || "Oct 09, 2025")}" class="w-full h-9 px-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Vehicle Type</label>
          <select name="vehicleType" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-brand-500">
            <option value="boxTruck" ${(existing?.vehicleType || "boxTruck") === "boxTruck" ? "selected" : ""}>Box Truck</option>
            <option value="cargoVan" ${existing?.vehicleType === "cargoVan" ? "selected" : ""}>Cargo Van</option>
            <option value="caboverTruck" ${existing?.vehicleType === "caboverTruck" ? "selected" : ""}>Cabover Reefer Truck</option>
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Carrier</label>
          <select name="carrier" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-brand-500">
            ${["Heroes Fleet Group", "Heroes Express Air", "Heroes ColdChain"].map(c => `<option value="${c}" ${(existing?.carrier || "Heroes Fleet Group") === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Current Hub</label>
          <select name="currentCity" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-brand-500">
            ${cities.map(c => `<option value="${c}" ${(existing?.currentCity || "Cleveland, OH") === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Next Hub</label>
          <select name="nextCity" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-brand-500">
            ${cities.map(c => `<option value="${c}" ${(existing?.nextCity || "Boston, MA") === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Cargo Weight (kg)</label>
          <input name="weightKg" type="number" min="50" value="${existing?.weightKg || 4200}" class="w-full h-9 px-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Cargo Type</label>
          <input name="cargoType" type="text" value="${esc(existing?.cargoType || "Electronics, Fragile")}" class="w-full h-9 px-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500" />
        </div>
      </div>
      <div class="pt-3 border-t border-slate-100 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold">${isEdit ? "Save Changes" : "Create Order"}</button>
      </div>
    </form>
  `);
}

function submitOrderForm(e, editId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const id = (fd.get("id") || "").trim();
  const address = (fd.get("address") || "").trim();
  const assignedTo = (fd.get("assignedTo") || "").trim();
  const eta = (fd.get("eta") || "").trim();
  const errEl = document.getElementById("order-form-err");

  if (!id || !address || !assignedTo || !eta) {
    if (errEl) {
      errEl.textContent = "Please fill in all required fields (*).";
      errEl.classList.remove("hidden");
    }
    return;
  }

  if (editId) {
    const o = appState.orders.find(x => x.id === editId);
    if (o) {
      o.status = fd.get("status");
      o.address = address;
      o.assignedTo = assignedTo;
      o.eta = eta;
      o.vehicleType = fd.get("vehicleType");
      o.carrier = fd.get("carrier");
      o.currentCity = fd.get("currentCity");
      o.nextCity = fd.get("nextCity");
      o.weightKg = Number(fd.get("weightKg")) || o.weightKg;
      o.cargoType = (fd.get("cargoType") || "General Freight").trim();
    }
    showToast(`Updated shipment ${editId}`, "success");
  } else {
    if (appState.orders.some(x => x.id.toLowerCase() === id.toLowerCase())) {
      if (errEl) {
        errEl.textContent = `Shipment ID ${id} already exists.`;
        errEl.classList.remove("hidden");
      }
      return;
    }
    const newOrder = {
      id,
      status: fd.get("status"),
      address,
      eta,
      assignedTo,
      assigneeAvatar: ASSETS.avatarLisa,
      carrier: fd.get("carrier"),
      vehicleType: fd.get("vehicleType"),
      distanceKm: 320,
      progressPct: 35,
      originCity: fd.get("currentCity"),
      currentCity: fd.get("currentCity"),
      nextCity: fd.get("nextCity"),
      destCity: fd.get("nextCity"),
      stopsRemaining: 2,
      capacityPct: 70,
      weightKg: Number(fd.get("weightKg")) || 4200,
      volumeM3: 24,
      packages: 310,
      pallets: 10,
      cargoType: (fd.get("cargoType") || "General Freight").trim(),
      truckId: "Truck #HR-" + Math.floor(100 + Math.random() * 899),
      driverName: "Ethan Miller",
      driverAvatar: ASSETS.avatarDriver,
      driverPhone: "+1 (617) 555-0136",
      driverEmail: "e.miller@heroesfleet.example",
      perfScore: 93,
      complaints: 0,
      returnRate: 2,
      onTimeRate: 95,
      completedDeliveries: 112,
      avgDelayMin: 11,
      perf30d: [74,76,78,80,79,82,84,83,85,87,86,88,89,90,88,91,90,92,91,93,92,94,93,92,94,95,93,94,93,93],
      freightValue: 5400
    };
    appState.orders.unshift(newOrder);
    ui.selectedOrderId = newOrder.id;
    showToast(`Created shipment ${id}`, "success");
  }

  saveState();
  closeModal();
  renderCurrentView(false);
}

function openDocModal(editId) {
  const existing = editId ? appState.documents.find(d => d.id === editId) : null;
  const isEdit = !!existing;
  openModal(`
    <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">${isEdit ? `Edit Document ${esc(existing.id)}` : "Add Shipping Document"}</h3>
      <button onclick="closeModal()" class="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <form onsubmit="submitDocForm(event, '${isEdit ? esc(existing.id) : ""}')" class="p-5 space-y-3.5 text-xs">
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Doc ID *</label>
          <input name="id" required value="${esc(existing?.id || `BOL-${Math.floor(1000 + Math.random() * 8999)}`)}" ${isEdit ? "readonly" : ""} class="w-full h-9 px-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Order ID *</label>
          <input name="orderId" required value="${esc(existing?.orderId || "#HR00121")}" class="w-full h-9 px-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Document Type</label>
          <select name="type" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
            ${["Bill of Lading", "Cold-Chain Manifest", "Customs Clearance", "Proof of Delivery", "Cargo Insurance Cert"].map(t => `<option value="${t}" ${(existing?.type || "Bill of Lading") === t ? "selected" : ""}>${t}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Status</label>
          <select name="status" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
            ${["Verified", "Pending Review", "Action Needed"].map(s => `<option value="${s}" ${(existing?.status || "Verified") === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="pt-3 border-t border-slate-100 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg border border-slate-200 font-semibold text-slate-700">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold">${isEdit ? "Save" : "Create"}</button>
      </div>
    </form>
  `);
}

function submitDocForm(e, editId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  if (editId) {
    const d = appState.documents.find(x => x.id === editId);
    if (d) { d.orderId = fd.get("orderId").trim(); d.type = fd.get("type"); d.status = fd.get("status"); }
  } else {
    appState.documents.unshift({ id: fd.get("id").trim(), orderId: fd.get("orderId").trim(), type: fd.get("type"), carrier: "Heroes Fleet Group", issuedDate: "Oct 01, 2025", status: fd.get("status"), size: "1.2 MB" });
  }
  saveState(); closeModal(); renderCurrentView(false);
  showToast(editId ? "Document updated" : "Document created", "success");
}

function openFleetModal(editId) {
  const existing = editId ? appState.fleet.find(f => f.id === editId) : null;
  const isEdit = !!existing;
  openModal(`
    <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">${isEdit ? `Edit ${esc(existing.id)}` : "Add Fleet Vehicle"}</h3>
      <button onclick="closeModal()" class="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <form onsubmit="submitFleetForm(event, '${isEdit ? esc(existing.id) : ""}')" class="p-5 space-y-3.5 text-xs">
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Truck ID *</label>
          <input name="id" required value="${esc(existing?.id || `Truck #HR-${Math.floor(100 + Math.random() * 899)}`)}" ${isEdit ? "readonly" : ""} class="w-full h-9 px-3 rounded-lg border border-slate-200" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Model *</label>
          <input name="model" required value="${esc(existing?.model || "Heroes Freightliner M2 Box")}" class="w-full h-9 px-3 rounded-lg border border-slate-200" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Driver *</label>
          <input name="driver" required value="${esc(existing?.driver || "")}" placeholder="Driver full name" class="w-full h-9 px-3 rounded-lg border border-slate-200" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Hub City</label>
          <select name="hub" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
            ${Object.keys(CITY_COORDS).map(c => `<option value="${c}" ${(existing?.hub || "Boston, MA") === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Vehicle Type</label>
          <select name="type" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
            <option value="boxTruck" ${(existing?.type || "boxTruck") === "boxTruck" ? "selected" : ""}>Box Truck</option>
            <option value="cargoVan" ${existing?.type === "cargoVan" ? "selected" : ""}>Cargo Van</option>
            <option value="caboverTruck" ${existing?.type === "caboverTruck" ? "selected" : ""}>Cabover Truck</option>
          </select>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Status</label>
          <select name="status" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
            ${["Active", "Available", "Maintenance"].map(s => `<option value="${s}" ${(existing?.status || "Active") === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="pt-3 border-t border-slate-100 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg border border-slate-200 font-semibold text-slate-700">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold">${isEdit ? "Save" : "Add Vehicle"}</button>
      </div>
    </form>
  `);
}

function submitFleetForm(e, editId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  if (editId) {
    const f = appState.fleet.find(x => x.id === editId);
    if (f) { f.model = fd.get("model").trim(); f.driver = fd.get("driver").trim(); f.hub = fd.get("hub"); f.type = fd.get("type"); f.status = fd.get("status"); }
  } else {
    appState.fleet.unshift({ id: fd.get("id").trim(), model: fd.get("model").trim(), type: fd.get("type"), driver: fd.get("driver").trim(), hub: fd.get("hub"), status: fd.get("status"), capacityKg: 9000, onTimeRate: 95, mileageKm: 18500 });
  }
  saveState(); closeModal(); renderCurrentView(false);
  showToast(editId ? "Vehicle updated" : "Vehicle added to fleet", "success");
}

function openInvoiceModal(editId) {
  const existing = editId ? appState.invoices.find(i => i.id === editId) : null;
  const isEdit = !!existing;
  openModal(`
    <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">${isEdit ? `Edit Invoice ${esc(existing.id)}` : "Create Invoice"}</h3>
      <button onclick="closeModal()" class="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <form onsubmit="submitInvoiceForm(event, '${isEdit ? esc(existing.id) : ""}')" class="p-5 space-y-3.5 text-xs">
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Invoice ID *</label>
          <input name="id" required value="${esc(existing?.id || `INV-2025-${Math.floor(850 + Math.random() * 140)}`)}" ${isEdit ? "readonly" : ""} class="w-full h-9 px-3 rounded-lg border border-slate-200" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Client Name *</label>
          <input name="client" required value="${esc(existing?.client || "")}" placeholder="e.g. Acme Supply Co." class="w-full h-9 px-3 rounded-lg border border-slate-200" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Order ID *</label>
          <input name="orderId" required value="${esc(existing?.orderId || "#HR00121")}" class="w-full h-9 px-3 rounded-lg border border-slate-200" />
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Amount (USD) *</label>
          <input name="amount" type="number" min="100" required value="${existing?.amount || 4500}" class="w-full h-9 px-3 rounded-lg border border-slate-200" />
        </div>
        <div class="col-span-2">
          <label class="block font-semibold text-slate-700 mb-1">Status</label>
          <select name="status" class="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
            ${["Paid", "Pending", "Overdue"].map(s => `<option value="${s}" ${(existing?.status || "Pending") === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="pt-3 border-t border-slate-100 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg border border-slate-200 font-semibold text-slate-700">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold">${isEdit ? "Save" : "Create Invoice"}</button>
      </div>
    </form>
  `);
}

function submitInvoiceForm(e, editId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  if (editId) {
    const inv = appState.invoices.find(x => x.id === editId);
    if (inv) { inv.client = fd.get("client").trim(); inv.orderId = fd.get("orderId").trim(); inv.amount = Number(fd.get("amount")) || inv.amount; inv.status = fd.get("status"); }
  } else {
    appState.invoices.unshift({ id: fd.get("id").trim(), orderId: fd.get("orderId").trim(), client: fd.get("client").trim(), amount: Number(fd.get("amount")) || 4500, dueDate: "Oct 25, 2025", status: fd.get("status"), method: "ACH Wire" });
  }
  saveState(); closeModal(); renderCurrentView(false);
  showToast(editId ? "Invoice updated" : "Invoice created", "success");
}

function confirmDelete(tableKey, id) {
  openModal(`
    <div class="p-6">
      <div class="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mb-3"><i data-lucide="trash-2" class="w-5 h-5"></i></div>
      <h3 class="text-base font-bold text-slate-900">Delete ${esc(id)}?</h3>
      <p class="text-xs text-slate-500 mt-1">This record will be removed and all dashboard KPIs &amp; charts will update immediately.</p>
      <div class="mt-5 flex justify-end gap-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button onclick="executeDelete('${tableKey}', '${esc(id)}')" class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Delete</button>
      </div>
    </div>
  `);
}

function executeDelete(tableKey, id) {
  const storeKey = tableKey === "billing" ? "invoices" : tableKey;
  appState[storeKey] = appState[storeKey].filter(x => x.id !== id);
  if (tableKey === "orders" && ui.selectedOrderId === id) {
    ui.selectedOrderId = appState.orders[0]?.id || null;
  }
  saveState();
  closeModal();
  renderCurrentView(false);
  showToast(`Deleted ${id}`, "success");
}

function openFullMapModal(orderId) {
  const order = appState.orders.find(o => o.id === orderId) || appState.orders[0];
  if (!order) return;
  openModal(`
    <div class="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
      <div>
        <h3 class="text-sm font-bold text-slate-900">Live Route Telemetry — ${esc(order.id)}</h3>
        <p class="text-[11px] text-slate-500">${esc(order.currentCity)} → ${esc(order.nextCity)} → ${esc(order.destCity)} (${order.progressPct}%)</p>
      </div>
      <button onclick="closeModal()" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <div class="p-4">
      <div id="full-route-map" class="w-full h-[360px] rounded-xl border border-slate-200 overflow-hidden"></div>
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span><strong>Vehicle:</strong> ${esc(order.truckId)} (${esc(order.driverName)})</span>
        <span><strong>Distance Traveled:</strong> ${formatDistance(order.distanceKm)}</span>
        <span><strong>ETA:</strong> ${esc(order.eta)}</span>
      </div>
    </div>
  `);

  setTimeout(() => {
    const el = document.getElementById("full-route-map");
    if (!el) return;
    const orig = CITY_COORDS[order.originCity] || [41.8781, -87.6298];
    const cur = CITY_COORDS[order.currentCity] || [41.4995, -81.6954];
    const next = CITY_COORDS[order.nextCity] || [42.8833, -78.8833];
    const dest = CITY_COORDS[order.destCity] || [42.3601, -71.0589];

    modalMapInstance = L.map(el).setView(cur, 6);
    L.tileLayer("https://services.arcgisonline.com/arcgis/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Tiles &copy; Esri",
      maxZoom: 18
    }).addTo(modalMapInstance);

    L.polyline([orig, cur], { color: "#4F46E5", weight: 4 }).addTo(modalMapInstance);
    L.polyline([cur, next, dest], { color: "#F59E0B", weight: 3.5, dashArray: "7,6" }).addTo(modalMapInstance);

    L.circleMarker(orig, { radius: 6, color: "#4F46E5", fillColor: "#FFFFFF", fillOpacity: 1, weight: 2.5 }).addTo(modalMapInstance).bindPopup(`Origin: ${order.originCity}`);
    L.circleMarker(cur, { radius: 8, color: "#4F46E5", fillColor: "#F59E0B", fillOpacity: 1, weight: 3 }).addTo(modalMapInstance).bindPopup(`<strong>${order.truckId}</strong><br/>Current: ${order.currentCity}`).openPopup();
    L.circleMarker(dest, { radius: 7, color: "#10B981", fillColor: "#10B981", fillOpacity: 1, weight: 2 }).addTo(modalMapInstance).bindPopup(`Destination: ${order.destCity}`);

    modalMapInstance.fitBounds([orig, cur, next, dest], { padding: [36, 36] });
    setTimeout(() => modalMapInstance && modalMapInstance.invalidateSize(), 120);
  }, 60);
}

function openContactDriverModal(orderId) {
  const order = appState.orders.find(o => o.id === orderId);
  if (!order) return;
  openModal(`
    <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">Message Driver — ${esc(order.driverName)}</h3>
      <button onclick="closeModal()" class="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <form onsubmit="event.preventDefault(); closeModal(); showToast('Dispatch message sent to ${esc(order.driverName)}', 'success');" class="p-5 space-y-3 text-xs">
      <div class="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
        <img src="${order.driverAvatar}" onerror="imgFallback(this, '${esc(order.driverName)}')" class="w-10 h-10 rounded-full object-cover" />
        <div>
          <p class="font-bold text-slate-900">${esc(order.driverName)} (${esc(order.truckId)})</p>
          <p class="text-slate-500">${esc(order.driverEmail)} · ${esc(order.driverPhone)}</p>
        </div>
      </div>
      <textarea required rows="3" placeholder="Send route update or priority instruction..." class="w-full p-3 rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500"></textarea>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-lg border border-slate-200 font-semibold text-slate-700">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold">Send Message</button>
      </div>
    </form>
  `);
}

function openResetConfirm() {
  openModal(`
    <div class="p-6">
      <h3 class="text-base font-bold text-slate-900">Reset Workspace to Default Data?</h3>
      <p class="text-xs text-slate-500 mt-1.5">This restores all default Heroes Logistics orders, fleet units, documents, and invoices.</p>
      <div class="mt-5 flex justify-end gap-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700">Cancel</button>
        <button onclick="executeResetData()" class="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold">Reset Now</button>
      </div>
    </div>
  `);
}

function executeResetData() {
  appState = createDefaultState();
  ui.selectedOrderId = "#HR00121";
  ui.orderStatusFilter = "All";
  saveState();
  closeModal();
  renderNotifications();
  renderCurrentView(true);
  showToast("Workspace restored to default dataset", "info");
}

function exportAllData() {
  try {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "heroes-logistics-backup.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported heroes-logistics-backup.json", "success");
  } catch (e) {
    showToast("Export ready in memory", "info");
  }
}

// =========================================================================
// 14. GLOBAL KEYBOARD & BACKDROP HANDLERS + INITIALIZATION
// =========================================================================
document.addEventListener("click", (e) => {
  if (!e.target.closest("#notif-btn") && !e.target.closest("#notif-dropdown")) {
    document.getElementById("notif-dropdown")?.classList.add("hidden");
  }
  if (!e.target.closest("#profile-trigger") && !e.target.closest("#profile-dropdown")) {
    document.getElementById("profile-dropdown")?.classList.add("hidden");
  }
  if (!e.target.closest("#search-filter-btn") && !e.target.closest("#quick-filter-popover")) {
    document.getElementById("quick-filter-popover")?.classList.add("hidden");
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeModal();
    closeAllDropdowns();
    closeMobileDetailDrawer();
    toggleMobileSidebar(false);
  }
});

// Inline event attributes in the HTML and rendered templates call these handlers.
Object.assign(window, {
  applyCarrierFilter,
  applyOrderSort,
  bulkAdvanceOrders,
  bulkDeleteItems,
  changePage,
  changePerPage,
  closeAllDropdowns,
  closeDetailPanel,
  closeMobileDetailDrawer,
  closeModal,
  confirmDelete,
  copyTextToClipboard,
  cycleDocStatus,
  cycleFleetStatus,
  cycleInvoiceStatus,
  cycleOrderStatus,
  executeBulkDelete,
  executeDelete,
  executeResetData,
  exportAllData,
  handleGlobalSearch,
  handleHeaderCta,
  imgFallback,
  markAllNotificationsRead,
  openContactDriverModal,
  openDocModal,
  openFleetModal,
  openFullMapModal,
  openInvoiceModal,
  openOrderModal,
  openResetConfirm,
  resetAllFilters,
  saveSettingsForm,
  selectOrder,
  setChartTimeframe,
  setOrderStatusTab,
  setOrdersMode,
  setSpecificOrderStatus,
  setTableStatusFilter,
  showToast,
  submitDocForm,
  submitFleetForm,
  submitInvoiceForm,
  submitOrderForm,
  switchView,
  toggleMobileSidebar,
  toggleNotificationRead,
  toggleNotifications,
  toggleProfileDropdown,
  toggleQuickFilterPopover,
  toggleRowSelect,
  toggleSelectAll,
  toggleTableSort,
});

window.addEventListener("DOMContentLoaded", () => {
  renderSidebar();
  renderNotifications();
  switchView("orders");
});
