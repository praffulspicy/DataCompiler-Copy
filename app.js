(() => {
  "use strict";

  const state = {
    terminal: "",
    payDate: "",
    dswFileName: "",
    rows: [],          // Flat list of review rows (split_total, split_driver, single)
    splitGroups: [],   // References to split groups for vehicle toggling & math
    multiDrivers: [],  // Consolidated multi-route drivers
    ukgRows: [],       // Final compiled UKG Import rows
    employees: [],
    routes: []
  };

  let deferredPrompt = null;

  // -------------------------------------------------------
  // Initialization
  // -------------------------------------------------------
  function init() {
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

    window.addEventListener("beforeinstallprompt", e => {
      e.preventDefault();
      deferredPrompt = e;
      const btn = document.getElementById("btnInstallApp");
      if (btn) btn.classList.remove("hidden");
  });

    const btnInstall = document.getElementById("btnInstallApp");
    if (btnInstall) {
      btnInstall.addEventListener("click", async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        btnInstall.classList.add("hidden");
  });
  }

    const savedTheme = localStorage.getItem("dsw_theme") || "light";
    applyTheme(savedTheme);

    const savedEmp = localStorage.getItem("dsw_custom_employees");
    const savedRoutes = localStorage.getItem("dsw_custom_routes");
    state.employees = savedEmp ? JSON.parse(savedEmp) : (window.MASTER_DATA?.employees || []);
    state.routes = savedRoutes ? JSON.parse(savedRoutes) : (window.MASTER_DATA?.routes || []);

    document.getElementById("empStatus").textContent =
      `${state.employees.length} Employees • ${state.routes.length} Routes Loaded`;

    bindEvents();
    renderDirectory();
    updateKPIs();
  }

  function applyTheme(theme) {
    const btn = document.getElementById("btnThemeToggle");
    if (theme === "dark") {
      document.body.classList.add("dark");
      if (btn) btn.textContent = "☀️ Light Mode";
    } else {
      document.body.classList.remove("dark");
      if (btn) btn.textContent = "🌙 Dark Mode";
    }
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById(btn.dataset.tab).classList.add("active");
  });
  });

    // Modals
    document.getElementById("btnRulesHelp").addEventListener("click", () => {
      document.getElementById("modalRules").classList.remove("hidden");
  });
    document.querySelectorAll("[data-close]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.getElementById(btn.dataset.close).classList.add("hidden");
  });
  });

    // Dropzone UKG Data File
    const dzUkg = document.getElementById("dropZoneUkg");
    const fileUkg = document.getElementById("fileUkg");
    dzUkg.addEventListener("click", () => fileUkg.click());
    dzUkg.addEventListener("dragover", e => { e.preventDefault(); dzUkg.classList.add("dragover"); });
    dzUkg.addEventListener("dragleave", () => dzUkg.classList.remove("dragover"));
    dzUkg.addEventListener("drop", e => {
      e.preventDefault();
      dzUkg.classList.remove("dragover");
      if (e.dataTransfer.files.length) handleUkgFile(e.dataTransfer.files[0]);
  });
    fileUkg.addEventListener("change", e => {
      if (e.target.files.length) handleUkgFile(e.target.files[0]);
  });

    // Dropzone DSW
    const dzDsw = document.getElementById("dropZoneDsw");
    const fileDsw = document.getElementById("fileDsw");
    dzDsw.addEventListener("click", () => fileDsw.click());
    dzDsw.addEventListener("dragover", e => { e.preventDefault(); dzDsw.classList.add("dragover"); });
    dzDsw.addEventListener("dragleave", () => dzDsw.classList.remove("dragover"));
    dzDsw.addEventListener("drop", e => {
      e.preventDefault();
      dzDsw.classList.remove("dragover");
      if (e.dataTransfer.files.length) handleDswFile(e.dataTransfer.files[0]);
  });
    fileDsw.addEventListener("change", e => {
      if (e.target.files.length) handleDswFile(e.target.files[0]);
  });

    // Dropzone Optional Employee Directory
    const dzEmp = document.getElementById("dropZoneEmp");
    const fileEmp = document.getElementById("fileEmp");
    dzEmp.addEventListener("click", () => fileEmp.click());
    fileEmp.addEventListener("change", e => {
      if (e.target.files.length) handleEmpFile(e.target.files[0]);
  });

    // Controls
    document.getElementById("selectTerminal").addEventListener("change", e => {
      state.terminal = e.target.value;
      if (state.rows.length) {
        recomputeAll();
  }
  });
    document.getElementById("inputPayDate").addEventListener("change", e => {
      state.payDate = e.target.value.trim();
  });

    document.getElementById("btnCompile").addEventListener("click", compileUkgData);
    document.getElementById("btnExportAudit").addEventListener("click", exportAuditExcel);
    document.getElementById("btnExportUkg").addEventListener("click", exportUkgExcel);
    document.getElementById("btnClear").addEventListener("click", clearAll);
    document.getElementById("btnThemeToggle").addEventListener("click", () => {
      const next = document.body.classList.contains("dark") ? "light" : "dark";
      applyTheme(next);
      localStorage.setItem("dsw_theme", next);
    });
    document.getElementById("searchDir").addEventListener("input", renderDirectory);
    document.getElementById("btnAddDriver").addEventListener("click", () => openDriverModal(-1));
    document.getElementById("btnAddRoute").addEventListener("click", () => openRouteModal(-1));
    document.getElementById("btnSaveDriver").addEventListener("click", saveDriverModal);
    document.getElementById("btnSaveRoute").addEventListener("click", saveRouteModal);
  }

  // -------------------------------------------------------
  // Helpers
  // -------------------------------------------------------
  function cleanStr(s) {
    return String(s || "").toLowerCase().replace(/[^a-z]/g, "");
  }

  function num(v) {
    if (v === null || v === undefined || v === "") return 0;
    const n = Number(String(v).replace(/[^0-9.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  function detectTerminal(fileName, headerText) {
    const combined = (fileName + " " + headerText).toLowerCase();
    if (combined.includes("zarc") || combined.includes("305138") || combined.includes("arcadia")) return "Arcadia";
    if (combined.includes("zven") || combined.includes("309822") || combined.includes("ventura")) return "Ventura";
    if (combined.includes("qsnv") || combined.includes("301128") || combined.includes("burbank")) return "Burbank";
    return document.getElementById("selectTerminal").value || "Burbank";
  }

  function extractPayDate(headerText) {
    const str = String(headerText || "");
    const m = str.match(/Contract:\s*ALL\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})/i) || str.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
    if (m) return m[1];
    const d = new Date();
    return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
  }

  function getCostCenter1(term) {
    const t = String(term || "").toLowerCase();
    if (t === "ventura") return "Viewfinder Inc/Ventura/Operations - Non-Exempt/Driver Vehicle Operator";
    if (t === "arcadia") return "Laksh Inc/Arcadia/Operations - Non-Exempt/Driver Vehicle Operator";
    return "Laksh Inc/Burbank/Operations - Non-Exempt/Driver Vehicle Operator";
  }

  function getEIN(term) {
    return String(term || "").toLowerCase() === "ventura" ? "Viewfinder Inc" : "Laksh Inc";
  }

  function getRouteInfo(term, waNum) {
    const t = String(term || "").toLowerCase();
    const wa = String(waNum || "").trim();
    const found = state.routes.find(r => r.terminal.toLowerCase() === t && String(r.wa).trim() === wa);
    if (found) return found;
    let fallback = "North Hollywood Rt";
    if (t === "ventura") fallback = "Ventura Rt";
    if (t === "arcadia") fallback = "Eagle Rock Rt";
    return { terminal: term, wa, routeCode: fallback, avgMiles: 0 };
  }

  function findEmployeeMatch(fedExName) {
    const raw = String(fedExName || "").trim();
    if (!raw) return null;
    const cleanFedEx = cleanStr(raw);

    let cleanLast = cleanFedEx;
    let cleanFirst = "";
    if (raw.includes(",")) {
      const parts = raw.split(",");
      cleanLast = cleanStr(parts[0]);
      cleanFirst = cleanStr((parts[1] || "").trim().split(/\s+/)[0]);
  }

    // Pass 1: Alias exact match
    for (const emp of state.employees) {
      if (emp.alias) {
        const aliases = emp.alias.split(";");
        for (const a of aliases) {
          if (cleanStr(a) === cleanFedEx) return emp;
  }
  }
  }

    // Pass 2: First + Last in UKG Name
    if (cleanLast && cleanFirst) {
      for (const emp of state.employees) {
        const cUkg = cleanStr(emp.ukgName);
        if (cUkg.includes(cleanLast) && cUkg.includes(cleanFirst)) return emp;
  }
  }

    // Pass 3: Last name fallback
    if (cleanLast) {
      for (const emp of state.employees) {
        if (cleanStr(emp.ukgName).includes(cleanLast)) return emp;
  }
  }
    return null;
  }

  // Largest-Remainder Integer Allocation so split pieces ALWAYS sum to exact route total!
  function allocateProportional(totalInt, weights) {
    const total = Math.round(totalInt);
    const sumW = weights.reduce((a, b) => a + b, 0);
    if (total <= 0 || sumW <= 0) return weights.map(() => 0);

    const exacts = weights.map(w => (total * w) / sumW);
    const floors = exacts.map(x => Math.floor(x));
    let remainder = total - floors.reduce((a, b) => a + b, 0);

    const order = exacts
      .map((x, idx) => ({ idx, frac: x - floors[idx] }))
      .sort((a, b) => b.frac - a.frac);

    for (let i = 0; i < remainder && i < order.length; i++) {
      floors[order[i].idx] += 1;
  }
    return floors;
  }

  // -------------------------------------------------------
  // File Loading
  // -------------------------------------------------------
  function handleUkgFile(file) {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        if (aoa.length < 2) {
          alert("This UKG file appears to be empty.");
          return;
  }

        // Auto-detect Employee ID and Name columns from header row
        const hdr = (aoa[0] || []).map(h => String(h || "").toLowerCase().trim());
        let idCol = hdr.findIndex(h => h.includes("employee id") || h === "emp id" || h === "id");
        let nameCol = hdr.findIndex(h => h.includes("employee name") || h === "name" || h.includes("full name") || h.includes("employee"));
        if (idCol < 0) idCol = 0;
        if (nameCol < 0) nameCol = 1;

        let added = 0;
        const existingIds = new Set(state.employees.map(emp => String(emp.ukgId).trim()));
        for (let r = 1; r < aoa.length; r++) {
          const row = aoa[r] || [];
          const empId = String(row[idCol] || "").trim();
          const empName = String(row[nameCol] || "").trim();
          if (empId && empName && !existingIds.has(empId)) {
            state.employees.push({
              alias: empName,
              ukgName: empName,
              ukgId: empId,
              ein: getEIN(state.terminal),
              role: "Driver",
              terminal: state.terminal
  });
            existingIds.add(empId);
            added++;
  }
  }

        const statusEl = document.getElementById("ukgStatus");
        statusEl.textContent = `✓ ${file.name} (${aoa.length - 1} rows${added > 0 ? ` • +${added} new synced` : ""})`;
        statusEl.classList.add("loaded");

        if (added > 0) {
          renderDirectory();
          if (state.rows.length) {
            state.rows.forEach(row => {
              if (row.type !== "split_total" && !row.emp && row.driverName) {
                row.emp = findEmployeeMatch(row.driverName);
                if (row.emp?.role) row.role = row.emp.role;
  }
  });
            recomputeAll();
  }
  }
  } catch (err) {
        alert("Error reading UKG file: " + err.message);
  }
  };
    reader.readAsArrayBuffer(file);
  }

  function handleDswFile(file) {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        if (aoa.length < 5) {
          alert("This file does not look like a FedEx Daily Service Worksheet.");
          return;
  }

        const headerText = String(aoa[0]?.[0] || "");
        state.terminal = detectTerminal(file.name, headerText);
        state.payDate = extractPayDate(headerText);
        state.dswFileName = file.name;

        document.getElementById("selectTerminal").value = state.terminal;
        document.getElementById("inputPayDate").value = state.payDate;
        const statusEl = document.getElementById("dswStatus");
        statusEl.textContent = `✓ ${file.name} (${aoa.length} rows)`;
        statusEl.classList.add("loaded");

        parseRawDsw(aoa);
  } catch (err) {
        alert("Error reading Excel file: " + err.message);
  }
  };
    reader.readAsArrayBuffer(file);
  }

  function handleEmpFile(file) {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        const list = [];
        for (let r = 1; r < aoa.length; r++) {
          const row = aoa[r];
          const ukgId = String(row[2] || "").trim();
          if (!ukgId) continue;
          list.push({
            alias: String(row[0] || "").trim(),
            ukgName: String(row[1] || "").trim(),
            ukgId,
            ein: String(row[3] || "Laksh Inc").trim(),
            role: String(row[4] || "Driver").trim(),
            terminal: String(row[5] || "").trim()
  });
  }
        if (list.length > 0) {
          state.employees = list;
          localStorage.setItem("dsw_custom_employees", JSON.stringify(list));
          document.getElementById("empStatus").textContent = `✓ Updated: ${list.length} Employees`;
          renderDirectory();
          if (state.rows.length) recomputeAll();
  }
  } catch (err) {
        alert("Error reading Employee Directory: " + err.message);
  }
  };
    reader.readAsArrayBuffer(file);
  }

  // -------------------------------------------------------
  // Parse Raw DSW (Supports 2, 3, 4, or N-driver splits + Act PU Pkgs!)
  // -------------------------------------------------------
  function parseRawDsw(aoa) {
    state.rows = [];
    state.splitGroups = [];
    state.ukgRows = [];

    let r = 4; // 0-indexed row 4 = Excel Row 5
    while (r < aoa.length) {
      const row = aoa[r] || [];
      const svcA = String(row[0] || "").trim();
      const waName = String(row[1] || "").trim();
      const driverName = String(row[3] || "").trim();
      const waNum = String(row[4] || "").trim();

      const lowSvc = svcA.toLowerCase();
      if (lowSvc.includes("total") || lowSvc.includes("access is restricted") || lowSvc.includes("due to stop")) {
        r++;
        continue;
  }

      if (waNum && waNum !== "WA#") {
        // Check for N-way split (driverName blank, following rows share same WA# & have driverName)
        let splitCount = 0;
        if (!driverName) {
          let nextR = r + 1;
          while (
            nextR < aoa.length &&
            String((aoa[nextR] || [])[4] || "").trim() === waNum &&
            String((aoa[nextR] || [])[3] || "").trim() !== ""
          ) {
            splitCount++;
            nextR++;
  }
  }

        const routeInfo = getRouteInfo(state.terminal, waNum);

        if (splitCount >= 2) {
          // Split route parent row
          const rawMiles = num(row[24]);
          let totMiles = rawMiles;
          let milesAdj = false;
          if (totMiles === 0) {
            totMiles = routeInfo.avgMiles > 0 ? Math.round(routeInfo.avgMiles) : 75;
            milesAdj = true;
  } else if (totMiles > 115) {
            totMiles = routeInfo.avgMiles > 0 ? Math.round(routeInfo.avgMiles) : 115;
            milesAdj = true;
  }

          const parent = {
            id: `row_${state.rows.length}`,
            type: "split_total",
            waNum,
            waName,
            routeCode: routeInfo.routeCode,
            role: "",
            vehicleMode: "", // Mandatory selection: "" | "Same Vehicle" | "Different Vehicle"
            driverName: "",
            emp: null,
            disp: Math.round(num(row[5])),
            delStps: Math.round(num(row[9])),
            puStps: Math.round(num(row[11])),
            totalStps: Math.round(num(row[9]) + num(row[11])),
            actDelPkgs: Math.round(num(row[10])),
            actPuPkgs: Math.round(num(row[12])),
            largePkg: Math.round(num(row[10]) + num(row[12])),
            rtnPkg: Math.round(num(row[21])),
            miles: Math.round(totMiles),
            origMiles: rawMiles,
            milesAdjusted: milesAdj,
            payRuleNote: "Select Same / Diff Vehicle",
            splitGroupId: state.splitGroups.length
  };
          state.rows.push(parent);

          const subRows = [];
          for (let s = 1; s <= splitCount; s++) {
            const subRaw = aoa[r + s] || [];
            const subDriver = String(subRaw[3] || "").trim();
            const emp = findEmployeeMatch(subDriver);
            const role = emp?.role || "Driver";

            // Shifted columns in FedEx DSW split sub-rows:
            // Col 15 (idx 14): Act Del Stps
            // Col 16 (idx 15): Act Del Pkgs
            // Col 17 (idx 16): Act PU Stps
            // Col 18 (idx 17): Act PU Pkgs (Fixed! Left at 0 if FedEx left blank)
            const dDelStps = Math.round(num(subRaw[14]));
            const dDelPkgs = Math.round(num(subRaw[15]));
            const dPuStps = Math.round(num(subRaw[16]));
            const dPuPkgs = Math.round(num(subRaw[17]));

            const subObj = {
              id: `row_${state.rows.length}`,
              type: "split_driver",
              waNum,
              waName,
              routeCode: routeInfo.routeCode,
              role,
              vehicleMode: "",
              driverName: subDriver,
              emp,
              delStps: dDelStps,
              puStps: dPuStps,
              totalStps: dDelStps + dPuStps,
              actDelPkgs: dDelPkgs,
              actPuPkgs: dPuPkgs,
              largePkg: dDelPkgs + dPuPkgs,
              disp: 0,
              rtnPkg: 0,
              miles: 0,
              ukgDisp: 0,
              ukgLargePkg: 0,
              ukgRtnPkg: 0,
              ukgMiles: 0,
              ukgStops: 0,
              milesAdjusted: false,
              payRuleNote: "",
              splitGroupId: state.splitGroups.length
  };
            subRows.push(subObj);
            state.rows.push(subObj);
  }

          state.splitGroups.push({
            groupId: state.splitGroups.length,
            parent,
            subRows
  });

          r += splitCount + 1;
          continue;
  } else if (driverName) {
          // Single Driver Route
          const emp = findEmployeeMatch(driverName);
          const role = emp?.role || "Driver";
          const rawMiles = num(row[24]);
          let finalMiles = Math.round(rawMiles);
          let milesAdj = false;
          if (rawMiles > 115) {
            finalMiles = routeInfo.avgMiles > 0 ? Math.round(routeInfo.avgMiles) : 115;
            milesAdj = true;
  }

          const dDelStps = Math.round(num(row[9]));
          const dPuStps = Math.round(num(row[11]));
          const dDelPkgs = Math.round(num(row[10]));
          const dPuPkgs = Math.round(num(row[12]));
          const disp = Math.round(num(row[5]));
          const rtn = Math.round(num(row[21]));

          state.rows.push({
            id: `row_${state.rows.length}`,
            type: "single",
            waNum,
            waName,
            routeCode: routeInfo.routeCode,
            role,
            vehicleMode: "N/A",
            driverName,
            emp,
            delStps: dDelStps,
            puStps: dPuStps,
            totalStps: dDelStps + dPuStps,
            actDelPkgs: dDelPkgs,
            actPuPkgs: dPuPkgs,
            largePkg: dDelPkgs + dPuPkgs,
            disp,
            rtnPkg: rtn,
            miles: finalMiles,
            origMiles: rawMiles,
            ukgDisp: role === "Driver" ? disp : 0,
            ukgLargePkg: role === "Driver" ? (dDelPkgs + dPuPkgs) : 0,
            ukgRtnPkg: role === "Driver" ? rtn : 0,
            ukgMiles: role === "Driver" ? finalMiles : 0,
            ukgStops: role === "Driver" ? (dDelStps + dPuStps) : 0,
            milesAdjusted: milesAdj,
            payRuleNote: role === "Driver" ? "Solo Piecerate" : `${role} (0 pcs)`
  });
  }
  }
      r++;
  }

    recomputeAll();
  }

  // -------------------------------------------------------
  // Recompute Split Rules, Multi-Route Highlighting & KPIs
  // -------------------------------------------------------
  function recomputeAll() {
    // 1. Update single routes for Role & Terminal changes
    for (const row of state.rows) {
      if (row.type === "single") {
        const info = getRouteInfo(state.terminal, row.waNum);
        row.routeCode = info.routeCode;
        const isDrv = row.role === "Driver";
        row.ukgDelStps = isDrv ? row.delStps : 0;
        row.ukgPuStps = isDrv ? row.puStps : 0;
        row.ukgActDelPkgs = isDrv ? row.actDelPkgs : 0;
        row.ukgActPuPkgs = isDrv ? row.actPuPkgs : 0;
        row.ukgDisp = isDrv ? row.disp : 0;
        row.ukgLargePkg = isDrv ? row.largePkg : 0;
        row.ukgRtnPkg = isDrv ? row.rtnPkg : 0;
        row.ukgMiles = isDrv ? row.miles : 0;
        row.ukgStops = isDrv ? row.totalStps : 0;
        row.payRuleNote = isDrv ? "Solo Piecerate" : `${row.role} (Hourly/Salary → 0 pcs)`;
  }
  }

    // 2. Apply N-Way Split + Same/Different Vehicle Company Rules
    for (const grp of state.splitGroups) {
      const { parent, subRows } = grp;
      const info = getRouteInfo(state.terminal, parent.waNum);
      parent.routeCode = info.routeCode;
      subRows.forEach(s => { s.routeCode = info.routeCode; });

      const vMode = parent.vehicleMode;
      const driverSubs = subRows.filter(s => s.role === "Driver");

      // Calculate base proportional split (for preview & Different Vehicle)
      const wDisp = subRows.map(s => (parent.actDelPkgs > 0 ? s.actDelPkgs : s.totalStps));
      const wRtn = subRows.map(s => (parent.largePkg > 0 ? s.largePkg : s.totalStps));
      const wMiles = subRows.map(s => s.totalStps);

      const dispAlloc = allocateProportional(parent.disp, wDisp);
      const rtnAlloc = allocateProportional(parent.rtnPkg, wRtn);
      const milesAlloc = allocateProportional(parent.miles, wMiles);

      subRows.forEach((s, i) => {
        s.disp = dispAlloc[i];
        s.rtnPkg = rtnAlloc[i];
        s.miles = milesAlloc[i];
  });

      if (!vMode && subRows.some(s => !s.vehicleMode)) {
        // Check if all subRows have a vehicleMode set even if parent is Mixed
  }

      const allSubSelected = subRows.every(s => s.vehicleMode && s.vehicleMode !== "");
      if (!allSubSelected) {
        parent.payRuleNote = "⚠ Select Vehicle for all split drivers";
        subRows.forEach(s => {
          s.ukgDelStps = s.delStps; s.ukgPuStps = s.puStps; s.ukgActDelPkgs = s.actDelPkgs; s.ukgActPuPkgs = s.actPuPkgs;
          s.ukgDisp = 0; s.ukgLargePkg = 0; s.ukgRtnPkg = 0; s.ukgMiles = 0; s.ukgStops = 0;
          s.payRuleNote = s.vehicleMode ? `Set: ${s.vehicleMode}` : "Pending Vehicle Selection";
  });
  } else {
        // Group subRows by vehicle:
        // "Solo / Diff Vehicle" -> unique 1-person group per driver
        // "Shared Van A" / "Shared Van B" -> grouped together as same vehicle
        const vehGroups = new Map();
        subRows.forEach((s, idx) => {
          const gKey = s.vehicleMode === "Different Vehicle" ? `DIFF_${idx}` : s.vehicleMode;
          if (!vehGroups.has(gKey)) vehGroups.set(gKey, []);
          vehGroups.get(gKey).push(s);
  });

        let sameVehCount = 0;
        let diffVehCount = 0;
        for (const [gKey, members] of vehGroups.entries()) {
          const drvMembers = members.filter(m => m.role === "Driver");
          if (members.length === 1) {
            diffVehCount++;
            const m = members[0];
            if (m.role === "Driver") {
              m.ukgDelStps = m.delStps;
              m.ukgPuStps = m.puStps;
              m.ukgActDelPkgs = m.actDelPkgs;
              m.ukgActPuPkgs = m.actPuPkgs;
              m.ukgDisp = m.disp;
              m.ukgLargePkg = m.largePkg;
              m.ukgRtnPkg = m.rtnPkg;
              m.ukgMiles = m.miles;
              m.ukgStops = m.totalStps;
              m.payRuleNote = "Diff Vehicle → Own Split Share";
  } else {
              m.ukgDelStps = 0; m.ukgPuStps = 0; m.ukgActDelPkgs = 0; m.ukgActPuPkgs = 0;
              m.ukgDisp = 0; m.ukgLargePkg = 0; m.ukgRtnPkg = 0; m.ukgMiles = 0; m.ukgStops = 0;
              m.payRuleNote = `${m.role} (0 pcs)`;
  }
  } else {
            sameVehCount++;
            if (drvMembers.length >= 2) {
              members.forEach(m => {
                m.ukgDelStps = 0; m.ukgPuStps = 0; m.ukgActDelPkgs = 0; m.ukgActPuPkgs = 0;
                m.ukgDisp = 0; m.ukgLargePkg = 0; m.ukgRtnPkg = 0; m.ukgMiles = 0; m.ukgStops = 0;
                m.payRuleNote = m.role === "Driver" ? `${gKey}: 2+ Drivers → Helper (0 pcs)` : `${m.role} (0 pcs)`;
  });
  } else if (drvMembers.length === 1) {
              const sumDelStps = members.reduce((a, b) => a + b.delStps, 0);
              const sumPuStps = members.reduce((a, b) => a + b.puStps, 0);
              const sumActDel = members.reduce((a, b) => a + b.actDelPkgs, 0);
              const sumActPu = members.reduce((a, b) => a + b.actPuPkgs, 0);
              const sumDisp = members.reduce((a, b) => a + b.disp, 0);
              const sumLarge = members.reduce((a, b) => a + b.largePkg, 0);
              const sumRtn = members.reduce((a, b) => a + b.rtnPkg, 0);
              const sumMiles = members.reduce((a, b) => a + b.miles, 0);
              const sumStops = members.reduce((a, b) => a + b.totalStps, 0);
              members.forEach(m => {
                if (m.role === "Driver") {
                  m.ukgDelStps = sumDelStps; m.ukgPuStps = sumPuStps;
                  m.ukgActDelPkgs = sumActDel; m.ukgActPuPkgs = sumActPu;
                  m.ukgDisp = sumDisp; m.ukgLargePkg = sumLarge;
                  m.ukgRtnPkg = sumRtn; m.ukgMiles = sumMiles; m.ukgStops = sumStops;
                  m.payRuleNote = `${gKey}: 100% Van Pieces to Driver`;
  } else {
                  m.ukgDelStps = 0; m.ukgPuStps = 0; m.ukgActDelPkgs = 0; m.ukgActPuPkgs = 0;
                  m.ukgDisp = 0; m.ukgLargePkg = 0; m.ukgRtnPkg = 0; m.ukgMiles = 0; m.ukgStops = 0;
                  m.payRuleNote = `${m.role} (0 pcs)`;
  }
  });
  } else {
              members.forEach(m => {
                m.ukgDelStps = 0; m.ukgPuStps = 0; m.ukgActDelPkgs = 0; m.ukgActPuPkgs = 0;
                m.ukgDisp = 0; m.ukgLargePkg = 0; m.ukgRtnPkg = 0; m.ukgMiles = 0; m.ukgStops = 0;
                m.payRuleNote = `${gKey}: No Driver (0 pcs)`;
  });
  }
  }
  }

        if (sameVehCount > 0 && diffVehCount > 0) {
          parent.vehicleMode = "Mixed";
          parent.payRuleNote = "Mixed Vehicles (Per-Driver Rules Applied)";
  } else if (sameVehCount > 0) {
          parent.payRuleNote = "Same Vehicle Rules Applied";
  } else {
          parent.payRuleNote = "Different Vehicle Rules Applied";
  }
  }
  }

    // 3. Detect Multi-Route Drivers (2+ appearances across single + split rows)
    const driverCounts = new Map();
    for (const row of state.rows) {
      if (row.type === "split_total") continue;
      const key = row.emp?.ukgId || cleanStr(row.driverName);
      if (!key) continue;
      driverCounts.set(key, (driverCounts.get(key) || 0) + 1);
  }
    for (const row of state.rows) {
      if (row.type === "split_total") {
        row.isMultiRoute = false;
        continue;
  }
      const key = row.emp?.ukgId || cleanStr(row.driverName);
      const cnt = driverCounts.get(key) || 0;
      row.isMultiRoute = cnt >= 2;
      row.multiCount = cnt;
  }

    renderReviewTable();
    updateKPIs();
    checkGateBanner();
  }

  // -------------------------------------------------------
  // Compile UKG Data (Consolidates 2, 3+ routes into 1 entry per driver)
  // -------------------------------------------------------
  function compileUkgData() {
    const pendingSplits = state.splitGroups.filter(g => g.subRows.some(s => !s.vehicleMode));
    if (pendingSplits.length > 0) {
      const was = pendingSplits.map(g => `WA# ${g.parent.waNum}`).join(", ");
      alert(`Cannot compile yet!\n\nPlease select a Vehicle option for all drivers in:\n${was}`);
      return;
  }

    const grouped = new Map();

    for (const row of state.rows) {
      if (row.type === "split_total") continue;
      if (row.role !== "Driver" || !row.emp?.ukgId) continue;

      const id = row.emp.ukgId;
      if (!grouped.has(id)) {
        grouped.set(id, {
          empId: id,
          ukgName: row.emp.ukgName,
          routes: [],
          disp: 0,
          largePkg: 0,
          rtnPkg: 0,
          miles: 0,
          stops: 0,
          bestRouteCode: row.routeCode,
          bestRouteStops: -1
  });
  }
      const g = grouped.get(id);
      g.routes.push(`${row.waNum}${row.type === "split_driver" ? " (split)" : ""}`);
      g.disp += row.ukgDisp;
      g.largePkg += row.ukgLargePkg;
      g.rtnPkg += row.ukgRtnPkg;
      g.miles += row.ukgMiles;
      g.stops += row.ukgStops;

      if (row.ukgStops > g.bestRouteStops && row.routeCode) {
        g.bestRouteStops = row.ukgStops;
        g.bestRouteCode = row.routeCode;
  }
  }

    const ein = getEIN(state.terminal);
    const cc1 = getCostCenter1(state.terminal);
    const pDate = state.payDate || document.getElementById("inputPayDate").value;

    state.multiDrivers = [];
    state.ukgRows = [];

    for (const g of grouped.values()) {
      if (g.routes.length >= 2) {
        state.multiDrivers.push(g);
  }

      const categories = [
        ["Disp,PKG HDL & Scan", g.disp],
        ["Large Pkg, photo & Pkg Handling", g.largePkg],
        ["Rtn Pkg Pay", g.rtnPkg],
        ["Mileage Pay", g.miles],
        [g.bestRouteCode, g.stops]
      ];

      for (const [cc2, qty] of categories) {
        if (cc2 && qty > 0) {
          state.ukgRows.push({
            empId: g.empId,
            einName: ein,
            payDate: pDate,
            pieceQty: Math.round(qty),
            cc1,
            cc2
  });
  }
  }
  }

    renderMultiTable();
    renderUkgTable();
    updateKPIs();

    // Switch to UKG Preview tab
    document.querySelector('[data-tab="tabUkg"]').click();
  }

  // -------------------------------------------------------
  // Rendering
  // -------------------------------------------------------
  function renderReviewTable() {
    const tbody = document.getElementById("tbodyReview");
    if (!state.rows.length) {
      tbody.innerHTML = `<tr><td colspan="16" class="empty-cell">Load a FedEx Daily Service Worksheet (.xls or .xlsx) above to begin.</td></tr>`;
      return;
  }

    tbody.innerHTML = state.rows.map((r, idx) => {
      const classes = [];
      if (r.type === "split_total") classes.push("row-split-total");
      else if (!r.emp) classes.push("row-unmatched");
      else if (r.isMultiRoute) classes.push("row-multi");

      const roleCell = r.type === "split_total"
        ? `<span class="badge badge-blue">SPLIT (${state.splitGroups[r.splitGroupId].subRows.length})</span>`
        : `<select class="cell-select role-sel" data-idx="${idx}">
             ${["Driver", "Helper", "Trainee", "Manager"].map(opt => `<option value="${opt}" ${r.role === opt ? "selected" : ""}>${opt}</option>`).join("")}
           </select>`;

      const vehCell = r.type === "split_total"
        ? `<select class="cell-select veh-sel ${!r.vehicleMode ? "pending" : ""}" data-grp="${r.splitGroupId}">
             <option value="">-- Bulk Set --</option>
             <option value="Same Vehicle" ${r.vehicleMode === "Same Vehicle" ? "selected" : ""}>All Same Vehicle</option>
             <option value="Different Vehicle" ${r.vehicleMode === "Different Vehicle" ? "selected" : ""}>All Different Vehicle</option>
             ${r.vehicleMode === "Mixed" ? `<option value="Mixed" selected>Mixed (Per-Driver)</option>` : ""}
           </select>`
        : (r.type === "split_driver"
            ? `<select class="cell-select sub-veh-sel ${!r.vehicleMode ? "pending" : ""}" data-idx="${idx}">
                 <option value="">-- Select --</option>
                 <option value="Shared Van A" ${r.vehicleMode === "Shared Van A" ? "selected" : ""}>Same Vehicle (Van A)</option>
                 <option value="Shared Van B" ${r.vehicleMode === "Shared Van B" ? "selected" : ""}>Same Vehicle (Van B)</option>
                 <option value="Different Vehicle" ${r.vehicleMode === "Different Vehicle" ? "selected" : ""}>Different Vehicle</option>
               </select>`
            : "—");

      const driverDisplay = r.type === "split_total"
        ? `<em>Split Route Total</em>`
        : `${r.driverName} ${r.isMultiRoute ? `<span class="badge badge-purple">${r.multiCount}x Routes</span>` : ""}`;

      const matchedDisplay = r.type === "split_total"
        ? ""
        : (r.emp ? `${r.emp.ukgName} (${r.emp.ukgId})` : `<span class="badge badge-red">Unmatched</span><button class="btn-quick-add" data-name="${r.driverName.replace(/"/g, "&quot;")}">+ Add</button>`);

      const isApplied = (r.type === "split_driver" && state.splitGroups[r.splitGroupId].subRows.every(s => s.vehicleMode)) || r.type === "single";
      const dispVal = isApplied ? r.ukgDisp : r.disp;
      const delStpVal = isApplied ? r.ukgDelStps : r.delStps;
      const puStpVal = isApplied ? r.ukgPuStps : r.puStps;
      const actDelPkgVal = isApplied ? r.ukgActDelPkgs : r.actDelPkgs;
      const actPuPkgVal = isApplied ? r.ukgActPuPkgs : r.actPuPkgs;
      const lrgVal = isApplied ? r.ukgLargePkg : r.largePkg;
      const rtnVal = isApplied ? r.ukgRtnPkg : r.rtnPkg;
      const milVal = isApplied ? r.ukgMiles : r.miles;
      const stpVal = isApplied ? r.ukgStops : r.totalStps;

      return `<tr class="${classes.join(" ")}">
        <td>${r.waNum}</td>
        <td>${r.routeCode}</td>
        <td>${roleCell}</td>
        <td>${vehCell}</td>
        <td>${driverDisplay}</td>
        <td>${matchedDisplay}</td>
        <td class="num">${dispVal}</td>
        <td class="num">${delStpVal}</td>
        <td class="num">${puStpVal}</td>
        <td class="num">${stpVal}</td>
        <td class="num">${actDelPkgVal}</td>
        <td class="num">${actPuPkgVal}</td>
        <td class="num">${lrgVal}</td>
        <td class="num">${rtnVal}</td>
        <td class="num ${r.milesAdjusted ? "cell-miles-adj" : ""}">${milVal}</td>
        <td>${r.payRuleNote}</td>
      </tr>`;
  }).join("");

    // Bind inline dropdowns
    tbody.querySelectorAll(".role-sel").forEach(sel => {
      sel.addEventListener("change", e => {
        state.rows[Number(e.target.dataset.idx)].role = e.target.value;
        recomputeAll();
  });
  });
    tbody.querySelectorAll(".veh-sel").forEach(sel => {
      sel.addEventListener("change", e => {
        const grp = state.splitGroups[Number(e.target.dataset.grp)];
        const val = e.target.value;
        grp.parent.vehicleMode = val;
        if (val === "Same Vehicle") {
          grp.subRows.forEach(s => { s.vehicleMode = "Shared Van A"; });
  } else if (val === "Different Vehicle") {
          grp.subRows.forEach(s => { s.vehicleMode = "Different Vehicle"; });
  } else if (val === "") {
          grp.subRows.forEach(s => { s.vehicleMode = ""; });
  }
        recomputeAll();
  });
  });
    tbody.querySelectorAll(".sub-veh-sel").forEach(sel => {
      sel.addEventListener("change", e => {
        const row = state.rows[Number(e.target.dataset.idx)];
        row.vehicleMode = e.target.value;
        const grp = state.splitGroups[row.splitGroupId];
        const modes = new Set(grp.subRows.map(s => s.vehicleMode));
        if (modes.has("")) grp.parent.vehicleMode = "";
        else if (modes.size === 1 && modes.has("Different Vehicle")) grp.parent.vehicleMode = "Different Vehicle";
        else if (modes.size === 1) grp.parent.vehicleMode = "Same Vehicle";
        else grp.parent.vehicleMode = "Mixed";
        recomputeAll();
      });
    });
    tbody.querySelectorAll(".btn-quick-add").forEach(btn => {
      btn.addEventListener("click", e => {
        openDriverModal(-1, e.target.dataset.name);
      });
    });
  }

  function renderMultiTable() {
    const tbody = document.getElementById("tbodyMulti");
    if (!state.multiDrivers.length) {
      tbody.innerHTML = `<tr><td colspan="9" class="empty-cell">No multi-route drivers detected in this compiled run.</td></tr>`;
      return;
  }
    tbody.innerHTML = state.multiDrivers.map(d => `
      <tr class="row-multi">
        <td><strong>${d.ukgName}</strong></td>
        <td>${d.empId}</td>
        <td>${d.routes.join(" + ")}</td>
        <td>${d.bestRouteCode}</td>
        <td class="num">${d.disp}</td>
        <td class="num">${d.largePkg}</td>
        <td class="num">${d.rtnPkg}</td>
        <td class="num">${d.miles}</td>
        <td class="num">${d.stops}</td>
      </tr>
    `).join("");
  }

  function renderUkgTable() {
    const tbody = document.getElementById("tbodyUkg");
    if (!state.ukgRows.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Click "Compile UKG Data" to generate consolidated UKG rows.</td></tr>`;
      return;
  }
    tbody.innerHTML = state.ukgRows.map(u => `
      <tr>
        <td>${u.empId}</td>
        <td>${u.einName}</td>
        <td>${u.payDate}</td>
        <td class="num"><strong>${u.pieceQty}</strong></td>
        <td>${u.cc1}</td>
        <td>${u.cc2}</td>
      </tr>
    `).join("");
  }

  function renderDirectory() {
    const q = cleanStr(document.getElementById("searchDir").value);
    const emps = state.employees
      .map((e, i) => ({ ...e, _idx: i }))
      .filter(e => !q || cleanStr(e.ukgName + e.ukgId + e.alias).includes(q));
    document.getElementById("tbodyEmpDir").innerHTML = emps.slice(0, 200).map(e => `
      <tr>
        <td>${e.ukgName}</td>
        <td class="mono">${e.ukgId}</td>
        <td>${e.role}</td>
        <td>${e.terminal}</td>
        <td>${e.alias}</td>
        <td>
          <button class="btn-icon emp-edit" data-idx="${e._idx}" title="Edit">✎</button>
          <button class="btn-icon btn-icon-del emp-del" data-idx="${e._idx}" title="Delete">✕</button>
        </td>
      </tr>
    `).join("");

    const rts = state.routes
      .map((r, i) => ({ ...r, _idx: i }))
      .filter(r => !q || cleanStr(r.wa + r.routeCode + r.terminal).includes(q));
    document.getElementById("tbodyRoutesDir").innerHTML = rts.map(r => `
      <tr>
        <td>${r.terminal}</td>
        <td class="mono">${r.wa}</td>
        <td>${r.routeCode}</td>
        <td class="num">${r.avgMiles}</td>
        <td>
          <button class="btn-icon rt-edit" data-idx="${r._idx}" title="Edit">✎</button>
          <button class="btn-icon btn-icon-del rt-del" data-idx="${r._idx}" title="Delete">✕</button>
        </td>
      </tr>
    `).join("");

    document.querySelectorAll(".emp-edit").forEach(b => b.addEventListener("click", e => openDriverModal(Number(e.target.dataset.idx))));
    document.querySelectorAll(".emp-del").forEach(b => b.addEventListener("click", e => deleteDriver(Number(e.target.dataset.idx))));
    document.querySelectorAll(".rt-edit").forEach(b => b.addEventListener("click", e => openRouteModal(Number(e.target.dataset.idx))));
    document.querySelectorAll(".rt-del").forEach(b => b.addEventListener("click", e => deleteRoute(Number(e.target.dataset.idx))));
  }

  function openDriverModal(idx, prefillAlias = "") {
    document.getElementById("editDriverIdx").value = idx;
    const isEdit = idx >= 0;
    document.getElementById("modalDriverTitle").textContent = isEdit ? "Edit Driver" : "Add New Driver";
    const emp = isEdit ? state.employees[idx] : null;
    document.getElementById("drvUkgName").value = emp ? emp.ukgName : "";
    document.getElementById("drvUkgId").value = emp ? emp.ukgId : "";
    document.getElementById("drvRole").value = emp ? emp.role : "Driver";
    document.getElementById("drvTerminal").value = emp ? (emp.terminal || "Burbank") : (state.terminal || "Burbank");
    document.getElementById("drvAlias").value = emp ? emp.alias : prefillAlias;
    document.getElementById("modalDriver").classList.remove("hidden");
  }

  function saveDriverModal() {
    const idx = Number(document.getElementById("editDriverIdx").value);
    const ukgName = document.getElementById("drvUkgName").value.trim();
    const ukgId = document.getElementById("drvUkgId").value.trim();
    const role = document.getElementById("drvRole").value;
    const terminal = document.getElementById("drvTerminal").value;
    const alias = document.getElementById("drvAlias").value.trim();
    if (!ukgName || !ukgId) {
      alert("UKG Full Name and UKG Employee ID are required.");
      return;
    }
    const obj = { alias, ukgName, ukgId, ein: getEIN(terminal), role, terminal };
    if (idx >= 0) state.employees[idx] = obj;
    else state.employees.unshift(obj);

    localStorage.setItem("dsw_custom_employees", JSON.stringify(state.employees));
    document.getElementById("empStatus").textContent = `${state.employees.length} Employees • ${state.routes.length} Routes Loaded`;
    document.getElementById("modalDriver").classList.add("hidden");
    renderDirectory();
    if (state.rows.length) {
      state.rows.forEach(row => {
        if (row.type !== "split_total" && row.driverName) {
          const m = findEmployeeMatch(row.driverName);
          if (m) {
            row.emp = m;
            if (m.role) row.role = m.role;
          }
        }
      });
      recomputeAll();
    }
  }

  function deleteDriver(idx) {
    if (!confirm(`Remove ${state.employees[idx].ukgName} from directory?`)) return;
    state.employees.splice(idx, 1);
    localStorage.setItem("dsw_custom_employees", JSON.stringify(state.employees));
    document.getElementById("empStatus").textContent = `${state.employees.length} Employees • ${state.routes.length} Routes Loaded`;
    renderDirectory();
  }

  function openRouteModal(idx) {
    document.getElementById("editRouteIdx").value = idx;
    const isEdit = idx >= 0;
    document.getElementById("modalRouteTitle").textContent = isEdit ? "Edit Route" : "Add New Route";
    const rt = isEdit ? state.routes[idx] : null;
    document.getElementById("rtTerminal").value = rt ? rt.terminal : (state.terminal || "Burbank");
    document.getElementById("rtWa").value = rt ? rt.wa : "";
    document.getElementById("rtCode").value = rt ? rt.routeCode : "";
    document.getElementById("rtMiles").value = rt ? rt.avgMiles : 0;
    document.getElementById("modalRoute").classList.remove("hidden");
  }

  function saveRouteModal() {
    const idx = Number(document.getElementById("editRouteIdx").value);
    const terminal = document.getElementById("rtTerminal").value;
    const wa = document.getElementById("rtWa").value.trim();
    const routeCode = document.getElementById("rtCode").value.trim();
    const avgMiles = Number(document.getElementById("rtMiles").value) || 0;
    if (!wa || !routeCode) {
      alert("WA# and Route Code are required.");
      return;
    }
    const obj = { terminal, wa, desc: `WA ${wa}`, routeCode, avgMiles };
    if (idx >= 0) state.routes[idx] = obj;
    else state.routes.unshift(obj);

    localStorage.setItem("dsw_custom_routes", JSON.stringify(state.routes));
    document.getElementById("empStatus").textContent = `${state.employees.length} Employees • ${state.routes.length} Routes Loaded`;
    document.getElementById("modalRoute").classList.add("hidden");
    renderDirectory();
    if (state.rows.length) recomputeAll();
  }

  function deleteRoute(idx) {
    if (!confirm(`Remove WA# ${state.routes[idx].wa} (${state.routes[idx].routeCode})?`)) return;
    state.routes.splice(idx, 1);
    localStorage.setItem("dsw_custom_routes", JSON.stringify(state.routes));
    document.getElementById("empStatus").textContent = `${state.employees.length} Employees • ${state.routes.length} Routes Loaded`;
    renderDirectory();
  }

  function updateKPIs() {
    const driverRows = state.rows.filter(r => r.type !== "split_total");
    const pendingVeh = state.splitGroups.filter(g => g.subRows.some(s => !s.vehicleMode)).length;
    const unmatched = driverRows.filter(r => !r.emp).length;
    const multiIds = new Set(driverRows.filter(r => r.isMultiRoute).map(r => r.emp?.ukgId || cleanStr(r.driverName)));

    document.getElementById("kpiRoutes").textContent = state.rows.filter(r => r.type !== "split_driver").length;
    document.getElementById("kpiMulti").textContent = multiIds.size;
    document.getElementById("kpiPendingVehicle").textContent = pendingVeh;
    document.getElementById("kpiUnmatched").textContent = unmatched;
    document.getElementById("kpiUkgLines").textContent = state.ukgRows.length;

    document.getElementById("countReview").textContent = state.rows.length;
    document.getElementById("countMulti").textContent = state.multiDrivers.length;
    document.getElementById("countUkg").textContent = state.ukgRows.length;

    document.getElementById("btnCompile").disabled = state.rows.length === 0;
    document.getElementById("btnExportAudit").disabled = state.rows.length === 0;
    document.getElementById("btnExportUkg").disabled = state.ukgRows.length === 0;
  }

  function checkGateBanner() {
    const banner = document.getElementById("gateBanner");
    const pending = state.splitGroups.filter(g => g.subRows.some(s => !s.vehicleMode));
    if (pending.length > 0) {
      const was = pending.map(g => `WA# ${g.parent.waNum}`).join(", ");
      banner.innerHTML = `⚠ <strong>Action Required:</strong> Select Vehicle options for all drivers in ${pending.length} split route(s) (${was}) before compiling UKG Import.`;
      banner.classList.remove("hidden");
  } else {
      banner.classList.add("hidden");
  }
  }

  // -------------------------------------------------------
  // Excel Exports
  // -------------------------------------------------------
  function exportAuditExcel() {
    const wb = XLSX.utils.book_new();
    const reviewAoa = [
      ["WA#", "Route Code", "Role", "Same or Diff Vehicle", "Driver Name", "Matched UKG Name", "Matched UKG ID",
       "Disp,PKG HDL & Scan", "Del Stps", "PU Stps", "Total Stops", "Act Del Pkgs", "Act PU Pkgs", "Large Pkg", "Rtn Pkg Pay", "Mileage Pay", "Multi-Route", "Pay Rule Applied"]
    ];
    for (const r of state.rows) {
      const vMode = r.type === "split_total" ? r.vehicleMode : (r.type === "split_driver" ? r.vehicleMode : "N/A");
      const isApplied = (r.type === "split_driver" && state.splitGroups[r.splitGroupId].subRows.every(s => s.vehicleMode)) || r.type === "single";
      reviewAoa.push([
        r.waNum, r.routeCode, r.type === "split_total" ? "SPLIT TOTAL" : r.role, vMode || "PENDING",
        r.driverName, r.emp?.ukgName || "", r.emp?.ukgId || "",
        isApplied ? r.ukgDisp : r.disp,
        isApplied ? r.ukgDelStps : r.delStps,
        isApplied ? r.ukgPuStps : r.puStps,
        isApplied ? r.ukgStops : r.totalStps,
        isApplied ? r.ukgActDelPkgs : r.actDelPkgs,
        isApplied ? r.ukgActPuPkgs : r.actPuPkgs,
        isApplied ? r.ukgLargePkg : r.largePkg,
        isApplied ? r.ukgRtnPkg : r.rtnPkg,
        isApplied ? r.ukgMiles : r.miles,
        r.isMultiRoute ? `YES (${r.multiCount}x)` : "No",
        r.payRuleNote
      ]);
  }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(reviewAoa), "DSW_Audit");

    if (state.multiDrivers.length) {
      const multiAoa = [["Driver", "Emp ID", "Routes Worked", "Primary Route", "Disp", "Large Pkg", "Rtn Pkg", "Miles", "Stops"]];
      for (const m of state.multiDrivers) {
        multiAoa.push([m.ukgName, m.empId, m.routes.join(" + "), m.bestRouteCode, m.disp, m.largePkg, m.rtnPkg, m.miles, m.stops]);
  }
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(multiAoa), "Multi_Route_Summary");
  }

    const safeDate = (state.payDate || "Export").replace(/\//g, "-");
    XLSX.writeFile(wb, `DSW_Audit_${state.terminal}_${safeDate}.xlsx`);
  }

  function exportUkgExcel() {
    if (!state.ukgRows.length) return;
    const wb = XLSX.utils.book_new();
    const ukgAoa = [["Employee Id", "EIN Name", "Pay Date", "Piece Quantity", "Cost Center 1", "Cost Center 2"]];
    for (const u of state.ukgRows) {
      ukgAoa.push([u.empId, u.einName, u.payDate, u.pieceQty, u.cc1, u.cc2]);
  }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ukgAoa), "Sheet1");
    const safeDate = (state.payDate || "Export").replace(/\//g, "-");
    XLSX.writeFile(wb, `UKG_Import_${state.terminal}_${safeDate}.xlsx`);
  }

  function clearAll() {
    state.terminal = "";
    state.payDate = "";
    document.getElementById("selectTerminal").value = "";
    document.getElementById("inputPayDate").value = "";
    state.rows = [];
    state.splitGroups = [];
    state.multiDrivers = [];
    state.ukgRows = [];
    document.getElementById("fileUkg").value = "";
    const ukgStatusEl = document.getElementById("ukgStatus");
    ukgStatusEl.textContent = "Click or drag & drop UKG export file here";
    ukgStatusEl.classList.remove("loaded");
    document.getElementById("fileDsw").value = "";
    const statusEl = document.getElementById("dswStatus");
    statusEl.textContent = "Click or drag & drop DSW file here";
    statusEl.classList.remove("loaded");
    renderReviewTable();
    renderMultiTable();
    renderUkgTable();
    updateKPIs();
    checkGateBanner();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
