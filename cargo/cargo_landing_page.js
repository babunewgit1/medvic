/* =========================================================
   Jettly Cargo Charter search

   Runs the Cargo Charter landing page:
   - Every <form class="jt-search"> becomes a search bar with Pickup / Departure,
     Delivery / Destination, When (ready date) and Cargo Weight (one way only).
     Each bar has its own state, so several bars on one page never affect each other.
   - Submitting a bar opens the Cargo popup (.jt-popup) with the bar's values filled
     in. The popup collects routing, cargo, dimension, document and contact details,
     verifies the email and phone through Bubble, saves everything to sessionStorage
     (storeData) and sends the user to /aircraft, where search_v1.8.js calls
     webflow_one_way_flight with the cargo_ parameters.
   ========================================================= */
(() => {

   /* ---------- Settings ----------
      Algolia airport index, the results page, the Bubble workflows (email/phone
      verification, file upload) and the fixed lists used by the fields. */
   const ALGOLIA_APP_ID = "ZSPO7HB4MN";
   const ALGOLIA_SEARCH_KEY = "2a3621a18dca4f1fb757e9ddaea72440";
   const ALGOLIA_INDEX = "Airports";

   const RESULTS_URL = "/aircraft";

   const VERIFY_URL = "https://operators-dashboard.bubbleapps.io/api/1.1/wf/email_phone_verification";

   // File upload through Bubble's Data API ("Webflow Uploads" type):
   // 1. POST the file (base64) to FILE_UPLOAD_URL, which returns the new record's id.
   // 2. GET FILE_UPLOAD_URL/{id}, which returns the stored file's URL (file_file).
   // The URLs are sent as cargo_uploaded_files (a list of file URLs).
   const FILE_UPLOAD_URL = "https://jettly.com/api/1.1/obj/Webflow%20Uploads";
   const FILE_UPLOAD_TOKEN = "3985f224a2ac4e4962a62e35c11f9d6c";
   const FILE_TYPES = [".pdf", ".xlsx", ".xls", ".csv", ".jpg", ".jpeg", ".png", ".docx"];
   const MAX_FILE_MB = 10;
   const MAX_FILES = 10;

   const CALENDAR_MONTHS = 12;

   const RECOMMENDED = [
      { title: "Los Angeles, CA, United States", code: "US", query: "Los Angeles" },
      { title: "New York City, NY, United States", code: "US", query: "New York" },
      { title: "Miami, FL, United States", code: "US", query: "Miami" },
      { title: "Toronto, Ontario, Canada", code: "CA", query: "Toronto" },
      { title: "London, Greater London, England, United Kingdom", code: "GB", query: "London" },
   ];

   const TIMEZONES = [
      { label: "Local", zone: "" },
      { label: "UTC", zone: "UTC" },
      { label: "EST", zone: "America/New_York" },
      { label: "CST", zone: "America/Chicago" },
      { label: "MST", zone: "America/Denver" },
      { label: "PST", zone: "America/Los_Angeles" },
      { label: "GMT", zone: "Europe/London" },
      { label: "CET", zone: "Europe/Paris" },
      { label: "GST", zone: "Asia/Dubai" },
      { label: "IST", zone: "Asia/Kolkata" },
      { label: "SGT", zone: "Asia/Singapore" },
      { label: "AEST", zone: "Australia/Sydney" },
   ];

   const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

   const PIN_ICON =
      '<svg width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M8 17s6-5.2 6-10A6 6 0 0 0 2 7c0 4.8 6 10 6 10Z"/><circle cx="8" cy="7" r="2.2"/></svg>';

   /* ---------- Cargo lists ----------
      Recommended weights (kg / lbs) and lengths (cm / in) shown in the unit dropdowns,
      the suggested cities shown before the user types, the piece limit and the
      departure time sent with the search (the form has no departure time). */
   const WEIGHT_UNITS = {
      units: ["kg", "lbs"],
      factor: 2.20462262,
      decimals: [0, 0],
      presets: [
         [5000, 11000],
         [8000, 17500],
         [23000, 50700],
         [135000, 297000],
         [150000, 331000],
         [275000, 606000],
         [365140, 805000],
         [402000, 886000],
         [447696, 987000],
         [640000, 1411000],
      ],
   };

   const LENGTH_UNITS = {
      units: ["cm", "in"],
      factor: 1 / 2.54,
      decimals: [0, 2],
      presets: [
         [180, 70.87],
         [200, 78.74],
         [225, 88.58],
         [250, 98.43],
         [275, 108.27],
         [300, 118.11],
         [350, 137.8],
         [400, 157.48],
         [450, 177.17],
         [500, 196.85],
      ],
   };

   const PICKUP_CITIES = [
      "New York, United States",
      "Los Angeles, United States",
      "Chicago, United States",
      "Toronto, Canada",
      "Vancouver, Canada",
      "London, United Kingdom",
      "Paris, France",
      "Frankfurt, Germany",
      "Amsterdam, Netherlands",
      "Madrid, Spain",
   ];

   const DESTINATION_CITIES = [
      "Dubai, United Arab Emirates",
      "Doha, Qatar",
      "Singapore, Singapore",
      "Hong Kong, Hong Kong",
      "Tokyo, Japan",
      "Seoul, South Korea",
      "Beijing, China",
      "Mumbai, India",
      "Sydney, Australia",
      "Melbourne, Australia",
   ];

   const MAX_PIECES = 10;

   // Cargo has no departure time field, so the search is sent at midnight of the
   // ready date. Cargo has no passengers either, so pax is 0.
   const DEFAULT_DEPARTURE_TIME = "00:00";
   const CARGO_PAX = 0;

   /* ---------- Helpers ----------
      Date and number formatting, element creation, the 30-minute time list, the
      shared Algolia index and the conversion of an Algolia hit into the airport
      object the fields use (same values as the homepage search, hm_v1.1.js). */
   const pad = (n) => String(n).padStart(2, "0");
   const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
   const sameDay = (a, b) => !!a && !!b && a.getTime() === b.getTime();
   const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
   const formatDisplayDate = (d) => `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
   const formatIsoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
   const round = (n, decimals) => Math.round(n * 10 ** decimals) / 10 ** decimals;
   const formatNumber = (n, decimals = 0) =>
      Number(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: decimals });
   const COUNTRY_ACRONYMS = /\b(Usa|Uk|Uae|Drc)\b/g;
   const titleCase = (text = "") =>
      text
         .toLowerCase()
         .replace(/(^|[\s\-/(])\S/g, (c) => c.toUpperCase())
         .replace(COUNTRY_ACRONYMS, (word) => word.toUpperCase());

   const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
   };

   const TIMES = Array.from({ length: 48 }, (_, i) => {
      const hours = Math.floor(i / 2);
      const minutes = i % 2 ? "30" : "00";
      const h12 = hours % 12 || 12;
      return {
         label: `${pad(h12)}:${minutes} ${hours < 12 ? "AM" : "PM"}`,
         value: `${pad(hours)}:${minutes}`,
      };
   });

   let airportIndex = null;
   const getAirportIndex = () => {
      if (!airportIndex && window.algoliasearch) {
         airportIndex = window
            .algoliasearch(ALGOLIA_APP_ID, ALGOLIA_SEARCH_KEY)
            .initIndex(ALGOLIA_INDEX);
      }
      return airportIndex;
   };

   const airportFromHit = (hit) => {
      const code =
         hit["IATA Code"] || hit["ICAO Code"] || hit["FAA Code"] || hit["APP MAIN CODE"] || "";
      const city = hit.AirportCity || "";
      const name = hit.FullAirportName || hit.AirportNameShort || city;
      const country = titleCase(hit.Country || "");
      return {
         id: hit["unique id"] || hit.objectID,
         code,
         name,
         city,
         state: hit["State/Subdivision"] || "",
         country,
         label: code ? `${city || name} (${code})` : city || name,
         allFields: hit["All Fields"] || "",
         shortName: hit.AirportNameShort || "",
      };
   };

   /* ---------- Airport search cache ----------
      Every query is sent to Algolia only once per page load; repeating it (another
      field, the second search bar, the popup) shows the saved results instantly. */
   const airportResults = new Map();
   const airportRequests = new Map();

   const searchAirports = (query) => {
      const key = query.toLowerCase();
      if (airportResults.has(key)) return Promise.resolve(airportResults.get(key));
      if (!airportRequests.has(key)) {
         const index = getAirportIndex();
         if (!index) return Promise.reject(new Error("Algolia is not loaded"));
         const request = index
            .search(query, { hitsPerPage: 20 })
            .then(({ hits }) => {
               const airports = hits.map(airportFromHit);
               airportResults.set(key, airports);
               return airports;
            })
            .finally(() => airportRequests.delete(key));
         airportRequests.set(key, request);
      }
      return airportRequests.get(key);
   };

   const prefetchRecommended = () =>
      RECOMMENDED.forEach((place) => searchAirports(place.query).catch(() => {}));

   /* ---------- Country list ----------
      ISO code + dialling code (names come from the browser), flag images and the
      mapping from Algolia's country names ("USA") to the list. */
   const COUNTRY_CODES =
      "AF93 AX358 AL355 DZ213 AS1 AD376 AO244 AI1 AQ672 AG1 AR54 AM374 AW297 AU61 AT43 AZ994 BS1 BH973 BD880 BB1 BY375 BE32 BZ501 BJ229 BM1 BT975 BO591 BQ599 BA387 BW267 BR55 IO246 VG1 BN673 BG359 BF226 BI257 KH855 CM237 CA1 CV238 KY1 CF236 TD235 CL56 CN86 CX61 CC61 CO57 KM269 CG242 CD243 CK682 CR506 CI225 HR385 CU53 CW599 CY357 CZ420 DK45 DJ253 DM1 DO1 EC593 EG20 SV503 GQ240 ER291 EE372 SZ268 ET251 FK500 FO298 FJ679 FI358 FR33 GF594 PF689 GA241 GM220 GE995 DE49 GH233 GI350 GR30 GL299 GD1 GP590 GU1 GT502 GG44 GN224 GW245 GY592 HT509 HN504 HK852 HU36 IS354 IN91 ID62 IR98 IQ964 IE353 IM44 IL972 IT39 JM1 JP81 JE44 JO962 KZ7 KE254 KI686 XK383 KW965 KG996 LA856 LV371 LB961 LS266 LR231 LY218 LI423 LT370 LU352 MO853 MG261 MW265 MY60 MV960 ML223 MT356 MH692 MQ596 MR222 MU230 YT262 MX52 FM691 MD373 MC377 MN976 ME382 MS1 MA212 MZ258 MM95 NA264 NR674 NP977 NL31 NC687 NZ64 NI505 NE227 NG234 NU683 NF672 KP850 MK389 MP1 NO47 OM968 PK92 PW680 PS970 PA507 PG675 PY595 PE51 PH63 PN64 PL48 PT351 PR1 QA974 RE262 RO40 RU7 RW250 BL590 SH290 KN1 LC1 MF590 PM508 VC1 WS685 SM378 ST239 SA966 SN221 RS381 SC248 SL232 SG65 SX1 SK421 SI386 SB677 SO252 ZA27 KR82 SS211 ES34 LK94 SD249 SR597 SJ47 SE46 CH41 SY963 TW886 TJ992 TZ255 TH66 TL670 TG228 TK690 TO676 TT1 TN216 TR90 TM993 TC1 TV688 UG256 UA380 AE971 GB44 US1 UY598 UZ998 VU678 VA39 VE58 VN84 VI1 WF681 EH212 YE967 ZM260 ZW263";

   let countryList = null;
   const getCountries = () => {
      if (countryList) return countryList;
      let names = null;
      try {
         names = new Intl.DisplayNames(["en"], { type: "region" });
      } catch {
         names = null;
      }
      countryList = COUNTRY_CODES.split(" ")
         .map((item) => {
            const code = item.slice(0, 2);
            return { code, dial: item.slice(2), name: names?.of(code) || code };
         })
         .sort((a, b) => a.name.localeCompare(b.name));
      return countryList;
   };

   const flagUrl = (code) => `https://flagcdn.com/w40/${code.toLowerCase()}.png`;

   const COUNTRY_ALIASES = { usa: "US", "united states": "US", uk: "GB", "united kingdom": "GB", uae: "AE" };
   const countryCodeFor = (name = "") => {
      const key = name.trim().toLowerCase();
      if (!key) return null;
      if (COUNTRY_ALIASES[key]) return COUNTRY_ALIASES[key];
      return getCountries().find((c) => c.name.toLowerCase() === key)?.code || null;
   };

   // "New York, United States" for an airport, using the full country name
   const countryName = (name = "") => {
      const code = countryCodeFor(name);
      return (code && getCountries().find((c) => c.code === code)?.name) || name;
   };
   const cityOf = (airport) =>
      airport ? [airport.city || airport.name, countryName(airport.country)].filter(Boolean).join(", ") : "";

   const SEARCH_ICON =
      '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="4.6"/><path d="m9.5 9.5 3 3"/></svg>';

   const TICK_ICON =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>';

   /* ---------- Calendar ----------
      Fills a scroll box with the next 12 months. Days before min are disabled;
      clicking a day marks it and calls onPick(date). */
   const renderCalendar = (scroll, { min, selected, onPick }) => {
      const first = new Date(min.getFullYear(), min.getMonth(), 1);
      const months = [];
      for (let m = 0; m < CALENDAR_MONTHS; m++) {
         const monthStart = new Date(first.getFullYear(), first.getMonth() + m, 1);
         const month = el("div", "jt-cal__month");
         month.append(
            el("p", "jt-cal__month-title", monthStart.toLocaleString("en-US", { month: "long", year: "numeric" })),
         );
         const grid = el("div", "jt-cal__grid");
         WEEKDAYS.forEach((day) => grid.append(el("span", "jt-cal__weekday", day)));
         for (let i = 0; i < monthStart.getDay(); i++) grid.append(el("span"));
         const daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
         for (let d = 1; d <= daysInMonth; d++) {
            const date = new Date(monthStart.getFullYear(), monthStart.getMonth(), d);
            const button = el("button", "jt-cal__day", String(d));
            button.type = "button";
            button.disabled = date < min;
            button.setAttribute("aria-label", date.toDateString());
            if (sameDay(date, selected)) button.classList.add("is-selected");
            button.addEventListener("click", () => {
               scroll.querySelector(".is-selected")?.classList.remove("is-selected");
               button.classList.add("is-selected");
               onPick(date);
            });
            grid.append(button);
         }
         month.append(grid);
         months.push(month);
      }
      scroll.replaceChildren(...months);
   };

   /* =========================================================
      Field kit
      Builds the fields and handles opening and closing their dropdowns. The search
      bar and the Cargo popup each get their own kit, so dropdowns in one never open,
      close or change the other.
      ========================================================= */
   let instanceCount = 0;

   function createFieldKit(root) {
      const uid = `jt${++instanceCount}`;

      /* ---------- Open / close ----------
         Only one dropdown is open at a time inside this root. */
      const allFields = () => [...root.querySelectorAll(".jt-field")];

      const closeField = (field) => {
         if (!field.classList.contains("is-open")) return;
         field.classList.remove("is-open");
         field.querySelector("[aria-expanded]")?.setAttribute("aria-expanded", "false");
         field.jtOnClose?.();
         if (!root.querySelector(".jt-field.is-open")) root.classList.remove("is-active");
      };

      const closeAll = (except) => allFields().forEach((f) => f !== except && closeField(f));

      const openField = (field) => {
         closeAll(field);
         if (field.classList.contains("is-open")) return;
         field.classList.add("is-open");
         field.querySelector("[aria-expanded]")?.setAttribute("aria-expanded", "true");
         root.classList.add("is-active");
         field.jtOnOpen?.();
      };

      const toggleField = (field) =>
         field.classList.contains("is-open") ? closeField(field) : openField(field);

      const makeFieldShell = (modifier, label) => {
         const field = el("div", `jt-field jt-field--${modifier}`);
         const box = el("button", "jt-field__box");
         box.type = "button";
         box.setAttribute("aria-expanded", "false");
         box.append(el("span", "jt-field__label", label));
         const value = el("span", "jt-field__value is-placeholder", "Select");
         box.append(value);
         field.append(box);
         box.addEventListener("click", () => toggleField(field));
         return { field, box, value };
      };

      const setValueText = (valueEl, text) => {
         valueEl.textContent = text || "Select";
         valueEl.classList.toggle("is-placeholder", !text);
      };

      /* ---------- Location field (Pickup / Delivery / Airport if known) ----------
         Typing searches the Algolia airport index. An empty field shows the recommended
         places. Arrow keys move through the results, Enter picks one. Leaving the field
         without picking puts the last picked airport back. */
      const createLocationField = (modifier, label, onPick, placeholder = "City or airport") => {
         const field = el("div", `jt-field jt-field--${modifier}`);
         const box = el("label", "jt-field__box");
         const input = el("input", "jt-field__input");
         const listId = `${uid}-${modifier}-${Math.random().toString(36).slice(2, 8)}`;
         input.type = "text";
         input.placeholder = placeholder;
         input.autocomplete = "off";
         input.setAttribute("role", "combobox");
         input.setAttribute("aria-expanded", "false");
         input.setAttribute("aria-controls", listId);
         input.setAttribute("aria-autocomplete", "list");
         box.append(el("span", "jt-field__label", label), input);

         const dropdown = el("div", "jt-dd jt-dd--location");
         const head = el("p", "jt-loc__head", "Recommended");
         const list = el("ul", "jt-loc__list");
         list.id = listId;
         list.setAttribute("role", "listbox");
         dropdown.append(head, list);
         dropdown.addEventListener("mousedown", (e) => e.preventDefault());
         field.append(box, dropdown);

         let selected = null;
         let timer;
         let latestQuery = "";
         let active = -1;

         const setActive = (index) => {
            active = index;
            [...list.children].forEach((item, i) => item.classList.toggle("is-active", i === index));
            list.children[index]?.scrollIntoView({ block: "nearest" });
         };

         const makeItem = (title, sub, code, onClick) => {
            const item = el("li", "jt-loc__item");
            item.setAttribute("role", "option");
            item.insertAdjacentHTML("afterbegin", PIN_ICON);
            const text = el("div");
            text.append(el("span", "jt-loc__title", title), el("span", "jt-loc__sub", sub));
            item.append(text, el("span", "jt-loc__code", code));
            item.addEventListener("click", onClick);
            return item;
         };

         const showMessage = (message) => {
            list.replaceChildren(el("li", "jt-loc__message", message));
            active = -1;
         };

         const showLoading = () => {
            const item = el("li", "jt-loc__message jt-loc__loading");
            item.append(el("span", "jt-loc__spinner"), el("span", "", "Searching airports..."));
            item.setAttribute("aria-live", "polite");
            list.replaceChildren(item);
            active = -1;
         };

         const showRecommended = () => {
            head.textContent = "Recommended";
            active = -1;
            list.replaceChildren(
               ...RECOMMENDED.map((place) =>
                  makeItem(place.title, "Any airport", place.code, () => {
                     input.value = place.query;
                     input.focus();
                     search({ immediate: true });
                  }),
               ),
            );
            prefetchRecommended();
         };

         const showAirports = (airports) => {
            head.textContent = "Airports";
            active = -1;
            if (!airports.length) return showMessage("No results found.");
            list.replaceChildren(
               ...airports.map((airport) =>
                  makeItem(
                     [airport.city, airport.state, airport.country].filter(Boolean).join(", ") ||
                        airport.name,
                     airport.name,
                     airport.code,
                     () => pick(airport),
                  ),
               ),
            );
         };

         const search = ({ immediate = false } = {}) => {
            const query = input.value.trim();
            latestQuery = query;
            clearTimeout(timer);
            if (!query) return showRecommended();
            if (!getAirportIndex()) return showMessage("Search is not available right now.");

            head.textContent = "Airports";
            const saved = airportResults.get(query.toLowerCase());
            if (saved) return showAirports(saved);

            showLoading();
            const run = () =>
               searchAirports(query)
                  .then((airports) => {
                     if (query === latestQuery) showAirports(airports);
                  })
                  .catch((error) => {
                     console.error("Algolia search error:", error);
                     if (query === latestQuery) showMessage("Error fetching results.");
                  });
            if (immediate) run();
            else timer = setTimeout(run, 150);
         };

         const pick = (airport) => {
            selected = airport;
            input.value = airport.label;
            field.classList.remove("has-error");
            closeField(field);
            onPick?.(airport);
         };

         field.jtOnOpen = () => {
            if (!input.value.trim() || selected) showRecommended();
            else search();
         };

         input.addEventListener("focus", () => {
            if (selected) input.select();
            openField(field);
         });

         input.addEventListener("input", () => {
            selected = null;
            field.classList.remove("has-error");
            openField(field);
            search();
         });

         input.addEventListener("keydown", (event) => {
            const items = [...list.querySelectorAll(".jt-loc__item")];
            if ((event.key === "ArrowDown" || event.key === "ArrowUp") && items.length) {
               event.preventDefault();
               if (!field.classList.contains("is-open")) openField(field);
               const next = active + (event.key === "ArrowDown" ? 1 : -1);
               setActive(Math.min(Math.max(next, 0), items.length - 1));
            }
            if (event.key === "Enter") {
               event.preventDefault();
               if (active > -1) items[active]?.click();
            }
         });

         input.addEventListener("blur", () => {
            if (selected && input.value !== selected.label) input.value = selected.label;
         });

         return {
            field,
            get value() {
               return selected;
            },
            set(airport) {
               selected = airport;
               input.value = airport ? airport.label : "";
            },
         };
      };

      /* ---------- City field (Pickup City / Destination City) ----------
         A text box with suggestions. An empty box shows the suggested cities; typing
         looks up airports in Algolia and lists their cities once each ("Dubai, United
         Arab Emirates"). Any typed text is accepted, so a city without an airport in
         the index can still be entered. */
      const createCityField = (modifier, label, suggestions) => {
         const field = el("div", `jt-field jt-field--city jt-field--${modifier}`);
         const box = el("label", "jt-field__box");
         const input = el("input", "jt-field__input");
         input.type = "text";
         input.placeholder = "Search city";
         input.autocomplete = "off";
         input.setAttribute("role", "combobox");
         input.setAttribute("aria-expanded", "false");
         input.setAttribute("aria-autocomplete", "list");
         box.append(el("span", "jt-field__label", label), input);

         const dropdown = el("div", "jt-dd jt-dd--location jt-dd--city");
         const list = el("ul", "jt-loc__list");
         list.setAttribute("role", "listbox");
         dropdown.append(list);
         dropdown.addEventListener("mousedown", (e) => e.preventDefault());
         field.append(box, dropdown);

         let timer;
         let latestQuery = "";
         let active = -1;

         const makeItem = (text) => {
            const item = el("li", "jt-loc__item jt-city__item");
            item.setAttribute("role", "option");
            item.insertAdjacentHTML("afterbegin", PIN_ICON);
            item.append(el("span", "jt-loc__title", text));
            item.addEventListener("click", () => {
               input.value = text;
               field.classList.remove("has-error");
               closeField(field);
            });
            return item;
         };

         const showCities = (cities) => {
            active = -1;
            if (!cities.length) return list.replaceChildren(el("li", "jt-loc__message", "No matching city. You can keep what you typed."));
            list.replaceChildren(...cities.map(makeItem));
         };

         const search = () => {
            const query = input.value.trim();
            latestQuery = query;
            clearTimeout(timer);
            if (!query) return showCities(suggestions);
            timer = setTimeout(() => {
               searchAirports(query)
                  .then((airports) => {
                     if (query !== latestQuery) return;
                     const cities = [...new Set(airports.map(cityOf).filter(Boolean))];
                     showCities(cities.slice(0, 10));
                  })
                  .catch(() => {
                     if (query === latestQuery) showCities([]);
                  });
            }, 150);
         };

         field.jtOnOpen = () => search();

         input.addEventListener("focus", () => openField(field));
         input.addEventListener("input", () => {
            field.classList.remove("has-error");
            openField(field);
            search();
         });
         input.addEventListener("keydown", (event) => {
            const items = [...list.querySelectorAll(".jt-city__item")];
            if ((event.key === "ArrowDown" || event.key === "ArrowUp") && items.length) {
               event.preventDefault();
               active = Math.min(Math.max(active + (event.key === "ArrowDown" ? 1 : -1), 0), items.length - 1);
               items.forEach((item, i) => item.classList.toggle("is-active", i === active));
               items[active].scrollIntoView({ block: "nearest" });
            }
            if (event.key === "Enter") {
               event.preventDefault();
               if (active > -1) items[active]?.click();
               else closeField(field);
            }
         });

         return {
            field,
            input,
            get value() {
               return input.value.trim();
            },
            set(text) {
               input.value = text || "";
               if (text) field.classList.remove("has-error");
            },
         };
      };

      /* ---------- Date field ----------
         Scrollable calendar of the next 12 months. Days before the minimum date
         (today, or the ready date for the delivery date) are disabled. */
      const createDateField = (modifier, label, { eyebrow, title, getMinDate, onPick } = {}) => {
         const { field, value: valueEl } = makeFieldShell(modifier, label);
         const dropdown = el("div", "jt-dd jt-dd--date");
         const scroll = el("div", "jt-cal__scroll");
         const done = el("button", "jt-dd__done", "Done");
         done.type = "button";
         dropdown.append(el("p", "jt-cal__eyebrow", eyebrow), el("p", "jt-cal__title", title), scroll, done);
         field.append(dropdown);

         let selected = null;

         const setDate = (date) => {
            selected = date || null;
            setValueText(valueEl, selected ? formatDisplayDate(selected) : "");
            if (selected) field.classList.remove("has-error");
            onPick?.(selected);
         };

         field.jtOnOpen = () => {
            renderCalendar(scroll, {
               min: getMinDate?.() || startOfDay(new Date()),
               selected,
               onPick: setDate,
            });
            const target = scroll.querySelector(".is-selected");
            scroll.scrollTop = target ? target.closest(".jt-cal__month").offsetTop - scroll.offsetTop : 0;
         };

         done.addEventListener("click", () => closeField(field));

         return {
            field,
            get value() {
               return selected;
            },
            set: setDate,
         };
      };

      /* ---------- Time field (Required Delivery Time) ----------
         Time zone select plus a list of times every 30 minutes. The list opens
         scrolled to the picked time, or to 10:00 AM when nothing is picked. */
      const createTimeField = (modifier, label) => {
         const { field, value: valueEl } = makeFieldShell(modifier, label);
         const dropdown = el("div", "jt-dd jt-dd--time");
         const tzSelect = el("select", "jt-time__tz");
         tzSelect.setAttribute("aria-label", "Time zone");
         TIMEZONES.forEach(({ label: tzLabel, zone }) => {
            const option = el("option", "", tzLabel);
            option.value = zone;
            tzSelect.append(option);
         });
         const list = el("div", "jt-time__list");
         dropdown.append(tzSelect, list);
         field.append(dropdown);

         let selected = null;

         TIMES.forEach((time) => {
            const option = el("button", "jt-time__option", time.label);
            option.type = "button";
            option.addEventListener("click", () => {
               list.querySelector(".is-selected")?.classList.remove("is-selected");
               option.classList.add("is-selected");
               selected = time;
               setValueText(valueEl, time.label);
               field.classList.remove("has-error");
               closeField(field);
            });
            list.append(option);
         });

         field.jtOnOpen = () => {
            const target = list.querySelector(".is-selected") || list.children[20];
            list.scrollTop = target.offsetTop - list.offsetTop - 8;
         };

         return {
            field,
            get value() {
               if (!selected) return null;
               return { ...selected, timezone: tzSelect.value };
            },
         };
      };

      /* ---------- Unit field (Cargo Weight, Total Weight, Length, Width, Height, Weight) ----------
         A "Type" box for any value, a unit switch (kg / lbs or cm / in) and a list of
         recommended values. The value keeps both units, e.g. 8,000 kg = 17,637 lbs.
         The switch decides which unit a typed number is in and which unit is shown
         first. Recommended values use the rounded pairs from the design. */
      const createUnitField = (modifier, label, config) => {
         const [unitA, unitB] = config.units;
         const [decA, decB] = config.decimals;
         const { field, value: valueEl } = makeFieldShell(modifier, label);
         field.classList.add("jt-field--unit");
         const dropdown = el("div", "jt-dd jt-dd--unit");
         dropdown.innerHTML = `
            <div class="jt-unit__head">
               <input class="jt-unit__input" type="number" min="0" step="any" inputmode="decimal" placeholder="Type" aria-label="${label}" />
               <div class="jt-unit__switch" role="group" aria-label="Unit">
                  <button class="jt-unit__btn" type="button" data-unit="${unitA}">${unitA}</button>
                  <button class="jt-unit__btn" type="button" data-unit="${unitB}">${unitB}</button>
               </div>
            </div>
            <p class="jt-unit__label">Recommended</p>
            <ul class="jt-unit__list" role="listbox"></ul>`;
         field.append(dropdown);

         const input = dropdown.querySelector(".jt-unit__input");
         const list = dropdown.querySelector(".jt-unit__list");
         const buttons = [...dropdown.querySelectorAll(".jt-unit__btn")];

         let unit = unitA;
         let value = null; // { [unitA]: number, [unitB]: number, preset: index | null }

         const text = (v) =>
            unit === unitA
               ? `${formatNumber(v[unitA], decA)} ${unitA} (${formatNumber(v[unitB], decB)} ${unitB})`
               : `${formatNumber(v[unitB], decB)} ${unitB} (${formatNumber(v[unitA], decA)} ${unitA})`;

         const presetValue = (index) => {
            const [a, b] = config.presets[index];
            return { [unitA]: a, [unitB]: b, preset: index };
         };

         const renderList = () => {
            list.replaceChildren(
               ...config.presets.map((_, index) => {
                  const v = presetValue(index);
                  const item = el("li", "jt-unit__item");
                  item.setAttribute("role", "option");
                  item.tabIndex = -1;
                  item.append(el("span", "", text(v)));
                  const isSelected = value?.preset === index;
                  item.classList.toggle("is-selected", isSelected);
                  if (isSelected) item.insertAdjacentHTML("beforeend", TICK_ICON);
                  item.addEventListener("click", () => {
                     input.value = "";
                     setValue(v);
                     closeField(field);
                  });
                  return item;
               }),
            );
         };

         // Switching unit shows a typed value in the new unit, so closing the list
         // does not read the old number as the new unit
         // (a number the user is still typing is kept and read in the new unit).
         const setUnit = (next) => {
            const shown = value && value.preset === null && input.value === String(value[unit]);
            unit = next;
            if (shown) input.value = value[unit];
            buttons.forEach((b) => b.classList.toggle("is-selected", b.dataset.unit === unit));
            renderList();
            if (value) setValueText(valueEl, text(value));
         };

         const setValue = (v) => {
            value = v;
            setValueText(valueEl, v ? text(v) : "");
            if (v) field.classList.remove("has-error");
            renderList();
            field.dispatchEvent(new CustomEvent("jt-unit:change", { bubbles: true }));
         };

         // A typed number, read in the selected unit
         const commitTyped = () => {
            const n = Number(input.value);
            if (!input.value || !(n > 0)) return;
            const v =
               unit === unitA
                  ? { [unitA]: round(n, decA), [unitB]: round(n * config.factor, decB), preset: null }
                  : { [unitA]: round(n / config.factor, decA), [unitB]: round(n, decB), preset: null };
            setValue(v);
         };

         buttons.forEach((b) => b.addEventListener("click", () => setUnit(b.dataset.unit)));
         input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
               event.preventDefault();
               commitTyped();
               closeField(field);
            }
         });

         field.jtOnOpen = () => {
            input.value = value && value.preset === null ? value[unit] : "";
            renderList();
            setTimeout(() => input.focus(), 0);
         };
         field.jtOnClose = commitTyped;

         setUnit(unitA);

         return {
            field,
            get value() {
               return value ? { [unitA]: value[unitA], [unitB]: value[unitB] } : null;
            },
            set(v) {
               if (!v) return setValue(null);
               const index = config.presets.findIndex(([a, b]) => a === v[unitA] && b === v[unitB]);
               setValue({ [unitA]: v[unitA], [unitB]: v[unitB], preset: index > -1 ? index : null });
            },
         };
      };

      /* ---------- Pieces field (Total Pieces) ----------
         Minus / plus buttons, quick picks 1-5 and a typed number, from 1 to 10
         ("Maximum 10 pieces per flight"). Stays empty until the user picks a number. */
      const createPiecesField = (modifier, label) => {
         const { field, value: valueEl } = makeFieldShell(modifier, label);
         const dropdown = el("div", "jt-dd jt-dd--pax");
         dropdown.innerHTML = `
            <p class="jt-pax__title">Number of Pieces</p>
            <p class="jt-pax__note">Maximum ${MAX_PIECES} pieces per flight</p>
            <div class="jt-pax__counter">
               <button class="jt-pax__step" type="button" data-step="-1" aria-label="Remove a piece">&minus;</button>
               <div class="jt-pax__count">
                  <input class="jt-pax__number" type="number" min="1" max="${MAX_PIECES}" step="1" inputmode="numeric" value="1" aria-label="Number of pieces" />
                  <span class="jt-pax__unit">piece</span>
               </div>
               <button class="jt-pax__step" type="button" data-step="1" aria-label="Add a piece">+</button>
            </div>
            <div class="jt-pax__chips">
               ${[1, 2, 3, 4, 5].map((n) => `<button class="jt-pax__chip" type="button" data-pax="${n}">${n}</button>`).join("")}
            </div>
            <button class="jt-dd__done" type="button">Done</button>`;
         field.append(dropdown);

         const number = dropdown.querySelector(".jt-pax__number");
         const unitEl = dropdown.querySelector(".jt-pax__unit");
         const steps = dropdown.querySelectorAll(".jt-pax__step");
         const chips = dropdown.querySelectorAll(".jt-pax__chip");
         let count = null;

         const setCount = (next, { keepInput = false } = {}) => {
            count = Math.min(Math.max(Math.floor(Number(next)) || 1, 1), MAX_PIECES);
            if (!keepInput) number.value = count;
            unitEl.textContent = count === 1 ? "piece" : "pieces";
            setValueText(valueEl, `${count} ${count === 1 ? "piece" : "pieces"}`);
            steps[0].disabled = count <= 1;
            steps[1].disabled = count >= MAX_PIECES;
            chips.forEach((chip) => chip.classList.toggle("is-selected", Number(chip.dataset.pax) === count));
            field.classList.remove("has-error");
         };

         number.addEventListener("input", () => {
            if (number.value !== "") setCount(number.value, { keepInput: Number(number.value) <= MAX_PIECES });
         });
         number.addEventListener("blur", () => setCount(number.value));
         number.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
               event.preventDefault();
               setCount(number.value);
               closeField(field);
            }
         });

         steps.forEach((step) =>
            step.addEventListener("click", () => setCount((count || 1) + (count ? Number(step.dataset.step) : 0))),
         );
         chips.forEach((chip) => chip.addEventListener("click", () => setCount(Number(chip.dataset.pax))));
         dropdown.querySelector(".jt-dd__done").addEventListener("click", () => {
            setCount(number.value);
            closeField(field);
         });

         return {
            field,
            get value() {
               return count;
            },
         };
      };

      /* ---------- Closing dropdowns ----------
         A click outside this root, Escape or moving focus out of a field closes it.
         Escape inside the popup closes only the dropdown, not the popup itself. */
      document.addEventListener("click", (event) => {
         if (!event.composedPath().includes(root)) closeAll();
      });

      root.addEventListener("keydown", (event) => {
         if (event.key !== "Escape") return;
         const field = root.querySelector(".jt-field.is-open");
         if (!field) return;
         event.stopPropagation();
         closeField(field);
         (field.querySelector("input:not(.jt-unit__input)") || field.querySelector(".jt-field__box"))?.focus();
      });

      root.addEventListener("focusout", (event) => {
         const field = event.target.closest(".jt-field");
         if (field && event.relatedTarget && !field.contains(event.relatedTarget)) closeField(field);
      });

      return {
         root,
         openField,
         closeField,
         closeAll,
         toggleField,
         setValueText,
         createLocationField,
         createCityField,
         createDateField,
         createTimeField,
         createUnitField,
         createPiecesField,
      };
   }

   /* ---------- Moves focus to the first input or button of a field ---------- */
   const focusField = (field) =>
      (field.querySelector("input:not(.jt-unit__input), textarea") || field.querySelector(".jt-field__box, button"))?.focus();

   /* ---------- Plain dropdown ----------
      Schedule Flexibility, Commodity / Cargo Type, How urgent and Recurring.
      The picked option gets the selected style and can be chosen with the mouse
      or the keyboard. */
   function initSelect(field, kit) {
      const box = field.querySelector(".jt-field__box");
      const valueEl = field.querySelector(".jt-field__value");
      const options = [...field.querySelectorAll(".jt-option")];
      let value = "";

      const choose = (option) => {
         options.forEach((item) => {
            item.classList.toggle("is-selected", item === option);
            item.setAttribute("aria-selected", String(item === option));
         });
         value = option ? option.dataset.value ?? option.textContent.trim() : "";
         kit.setValueText(valueEl, option ? option.textContent.trim() : "");
         field.classList.remove("has-error");
      };

      box.addEventListener("click", () => kit.toggleField(field));
      box.addEventListener("keydown", (event) => {
         if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
         event.preventDefault();
         kit.openField(field);
         (options.find((o) => o.classList.contains("is-selected")) || options[0])?.focus();
      });

      options.forEach((option, i) => {
         option.tabIndex = -1;
         option.setAttribute("role", "option");
         option.addEventListener("click", () => {
            choose(option);
            kit.closeField(field);
            box.focus();
         });
         option.addEventListener("keydown", (event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
               event.preventDefault();
               const next = i + (event.key === "ArrowDown" ? 1 : -1);
               options[Math.min(Math.max(next, 0), options.length - 1)].focus();
            }
            if (event.key === "Enter" || event.key === " ") {
               event.preventDefault();
               option.click();
            }
         });
      });

      return {
         field,
         get value() {
            return value;
         },
         reset: () => choose(null),
         choose: (text) => choose(options.find((o) => (o.dataset.value ?? o.textContent.trim()) === text) || null),
      };
   }

   /* ---------- Dropdown with a search box ----------
      Country and phone country code. Builds the country list once, filters it
      while typing and supports the arrow keys and Enter. */
   function initSearchList(field, kit, { toggle, renderItem, onChoose, placeholder }) {
      const dropdown = field.querySelector(".jt-dd");
      dropdown.innerHTML = `
         <div class="jt-find">
            <input class="jt-find__input" type="text" autocomplete="off" />
            ${SEARCH_ICON}
         </div>
         <ul class="jt-find__list" role="listbox"></ul>`;
      const input = dropdown.querySelector(".jt-find__input");
      const list = dropdown.querySelector(".jt-find__list");
      input.placeholder = placeholder;
      input.setAttribute("aria-label", placeholder);

      const items = getCountries().map((country) => {
         const item = el("li", "jt-find__item");
         item.setAttribute("role", "option");
         item.tabIndex = -1;
         renderItem(item, country);
         item.dataset.search = `${country.name} ${country.code} +${country.dial}`.toLowerCase();
         item.addEventListener("click", () => {
            list.querySelector(".is-selected")?.classList.remove("is-selected");
            item.classList.add("is-selected");
            onChoose(country);
            field.classList.remove("has-error");
            kit.closeField(field);
            toggle.focus();
         });
         item.addEventListener("keydown", (event) => {
            if (event.key === "Enter") item.click();
         });
         list.append(item);
         return { item, country };
      });

      input.addEventListener("input", () => {
         const query = input.value.trim().toLowerCase();
         items.forEach(({ item }) => (item.hidden = !!query && !item.dataset.search.includes(query)));
      });

      input.addEventListener("keydown", (event) => {
         if (event.key === "ArrowDown") {
            event.preventDefault();
            items.find(({ item }) => !item.hidden)?.item.focus();
         }
         if (event.key === "Enter") {
            event.preventDefault();
            items.find(({ item }) => !item.hidden)?.item.click();
         }
      });

      list.addEventListener("keydown", (event) => {
         if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
         event.preventDefault();
         const visible = items.filter(({ item }) => !item.hidden).map(({ item }) => item);
         const index = visible.indexOf(document.activeElement);
         const next = visible[index + (event.key === "ArrowDown" ? 1 : -1)];
         (next || (index <= 0 ? input : null))?.focus();
      });

      toggle.addEventListener("click", () => kit.toggleField(field));

      field.jtOnOpen = () => {
         input.value = "";
         items.forEach(({ item }) => (item.hidden = false));
         const selected = list.querySelector(".is-selected");
         list.scrollTop = selected ? selected.offsetTop - list.offsetTop - 40 : 0;
         setTimeout(() => input.focus(), 0);
      };

      return {
         select(code) {
            const found = items.find(({ country }) => country.code === code);
            found?.item.click();
            kit.closeField(field);
         },
      };
   }

   /* ---------- storeData for the /aircraft page ----------
      Same shape as the homepage one-way search (hm_v1.1.js), so search_v1.8.js sends
      it to webflow_one_way_flight. The flight leaves at midnight of the ready date
      with 0 passengers. Any cargo_ keys in data are copied in, and search_v1.8.js
      adds them to the request body. */
   const buildStoreData = ({ from, to, readyDate }, data = {}) => {
      const timeAsText = `${DEFAULT_DEPARTURE_TIME}:00`;
      const store = {
         way: "one way",
         fromId: from.id,
         toId: to.id,
         dateAsText: formatIsoDate(readyDate),
         timeAsText,
         pax: String(CARGO_PAX),
         appDate: formatIsoDate(readyDate),
         timeStamp: new Date(`${formatIsoDate(readyDate)}T${timeAsText}`).getTime(),
         formIdInput: from.allFields || from.label,
         toIdInput: to.allFields || to.label,
         fromShortName: from.shortName || from.name,
         toShortName: to.shortName || to.name,
         isFromNearby: "No",
         isToNearby: "No",
         trip_classification: "cargo",
      };
      Object.keys(data)
         .filter((key) => key.startsWith("cargo_"))
         .forEach((key) => (store[key] = data[key]));
      return store;
   };

   /* ---------- Go to the results page ----------
      Saves the search to recent searches (trip only, never the shipment or contact
      details), saves storeData to sessionStorage and opens the results page. */
   const goToResults = (store, url = RESULTS_URL) => {
      const recent = Object.fromEntries(Object.entries(store).filter(([key]) => !key.startsWith("cargo_")));
      const list = JSON.parse(localStorage.getItem("recentSearch") || "[]");
      list.unshift(recent);
      localStorage.setItem("recentSearch", JSON.stringify(list.slice(0, 5)));
      localStorage.removeItem("aircraft_details");
      sessionStorage.setItem("storeData", JSON.stringify(store));
      window.location.href = url;
   };

   /* =========================================================
      Search bar
      Pickup / Departure, Delivery / Destination, When (ready date) and Cargo Weight,
      one way only (the cargo_ parameters exist only on webflow_one_way_flight).
      Submitting a valid bar fires "jt-search:submit"; the listener at the bottom of
      this file opens the Cargo popup with the bar's values.
      ========================================================= */
   function initSearchBar(root) {
      if (root.jtSearch) return;
      const kit = createFieldKit(root);
      const rowBox = root.querySelector(".jt-search__fields");

      const from = kit.createLocationField("from", "Pickup / Departure");
      const to = kit.createLocationField("to", "Delivery / Destination");
      const when = kit.createDateField("when", "When", { eyebrow: "Departing", title: "Pick a ready date" });
      const weight = kit.createUnitField("weight", "Cargo Weight", WEIGHT_UNITS);

      const row = el("div", "jt-trip-row");
      row.append(from.field, to.field, when.field, weight.field);
      rowBox.append(row);
      root.dataset.trip = "one_way";

      const validate = () => {
         const missing = [];
         if (!from.value) missing.push(from.field);
         if (!to.value) missing.push(to.field);
         if (!when.value) missing.push(when.field);
         if (!weight.value) missing.push(weight.field);
         missing.forEach((field) => field.classList.add("has-error"));
         return missing;
      };

      const getData = () => ({
         from: from.value,
         to: to.value,
         readyDate: when.value,
         weight: weight.value,
      });

      root.addEventListener("submit", (event) => {
         event.preventDefault();
         kit.closeAll();
         const missing = validate();
         if (missing.length) return focusField(missing[0]);
         root.dispatchEvent(new CustomEvent("jt-search:submit", { detail: getData(), bubbles: true }));
      });

      root.jtSearch = { getData };
   }

   /* =========================================================
      Cargo popup
      Opens with the search bar's values filled in (pickup and destination cities
      and airports, ready date, total weight), collects routing, cargo, dimension,
      document and contact details and, on submit, verifies the email and phone
      before going to /aircraft. A cancelable "jt-popup:submit" event fires first;
      preventDefault() on it keeps the user on the page (useful while testing).
      ========================================================= */
   function initCargoPopup(popup) {
      if (popup.jtPopup) return popup.jtPopup;
      const form = popup.querySelector(".jt-popup__form");
      const dialog = popup.querySelector(".jt-popup__dialog");
      const kit = createFieldKit(form);

      /* ---------- Script-built fields ----------
         Each [data-slot] in the HTML is replaced by its field, so the Webflow embed
         only marks where they go. */
      const slot = (name, field) => {
         const target = form.querySelector(`[data-slot="${name}"]`);
         if (!target) {
            console.warn(`Cargo popup: [data-slot="${name}"] is missing.`);
            return field;
         }
         if (target.hasAttribute("data-required")) field.field.classList.add("is-required");
         target.replaceWith(field.field);
         return field;
      };

      const pickupCity = slot("pickup-city", kit.createCityField("pickup-city", "Pickup City", PICKUP_CITIES));
      const originAirport = slot(
         "origin-airport",
         kit.createLocationField("origin-airport", "Origin Airport if known", null, "Search airport"),
      );
      const destinationCity = slot(
         "destination-city",
         kit.createCityField("destination-city", "Destination City", DESTINATION_CITIES),
      );
      const destinationAirport = slot(
         "destination-airport",
         kit.createLocationField("destination-airport", "Destination Airport if known", null, "Search airport"),
      );

      let deliveryDate = null;
      const readyDate = slot(
         "ready-date",
         kit.createDateField("ready-date", "Ready Date", {
            eyebrow: "Departing",
            title: "Pick a ready date",
            // A delivery date before the new ready date is cleared
            onPick: (date) => {
               if (date && deliveryDate?.value && deliveryDate.value < date) deliveryDate.set(null);
            },
         }),
      );
      deliveryDate = slot(
         "delivery-date",
         kit.createDateField("delivery-date", "Required Delivery Date", {
            eyebrow: "Arrival",
            title: "Pick a delivery date",
            getMinDate: () => readyDate.value || startOfDay(new Date()),
         }),
      );
      const deliveryTime = slot("delivery-time", kit.createTimeField("delivery-time", "Required Delivery Time"));
      const totalPieces = slot("total-pieces", kit.createPiecesField("total-pieces", "Total Pieces"));
      const totalWeight = slot("total-weight", kit.createUnitField("total-weight", "Total Weight", WEIGHT_UNITS));

      const selects = {};
      form.querySelectorAll(".jt-select").forEach((field) => {
         selects[field.dataset.name] = initSelect(field, kit);
      });

      const textInput = (name) => form.querySelector(`[name="${name}"]`);
      const textValue = (name) => textInput(name)?.value.trim() || "";

      form.querySelectorAll(".jt-field--text").forEach((field) => {
         const control = field.querySelector("input, textarea");
         const label = field.querySelector(".jt-field__label");
         if (label) control.setAttribute("aria-label", label.textContent);
         control.addEventListener("input", () => field.classList.remove("has-error"));
      });

      // Special handling: at least one box must be ticked ("Unknown" is an option)
      const handlingBox = form.querySelector(".jt-handling");
      const handlingChecks = [...form.querySelectorAll('[name="cargo_special_handling"]')];
      handlingChecks.forEach((c) => c.addEventListener("change", () => handlingBox?.classList.remove("has-error")));

      /* ---------- Dimensions ----------
         One row per piece type: quantity counter, length, width, height and weight.
         "+ Add another piece" adds a row (up to 10); every extra row has a remove
         button. Each row is sent as one entry in the cargo_list_ parameters. */
      const dimsBox = form.querySelector("[data-dims]");
      const addPieceButton = form.querySelector("[data-add-piece]");
      const dimRows = [];

      const makeCounter = () => {
         const counter = el("div", "jt-qty");
         counter.innerHTML = `
            <span class="jt-field__label">Qty</span>
            <div class="jt-qty__row">
               <button class="jt-counter__step" type="button" data-step="-1" aria-label="One piece less">&minus;</button>
               <span class="jt-counter__value" aria-live="polite">1</span>
               <button class="jt-counter__step" type="button" data-step="1" aria-label="One piece more">+</button>
            </div>`;
         let qty = 1;
         const valueEl = counter.querySelector(".jt-counter__value");
         const minus = counter.querySelector('[data-step="-1"]');
         const set = (n) => {
            qty = Math.max(1, n);
            valueEl.textContent = qty;
            minus.disabled = qty <= 1;
         };
         counter.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => set(qty + Number(b.dataset.step))));
         set(1);
         return {
            element: counter,
            get value() {
               return qty;
            },
         };
      };

      const syncAddButton = () => {
         if (addPieceButton) addPieceButton.hidden = dimRows.length >= MAX_PIECES;
      };

      const addDimRow = () => {
         const row = el("div", "jt-dims__row");
         const qty = makeCounter();
         const length = kit.createUnitField("length", "Length", LENGTH_UNITS);
         const width = kit.createUnitField("width", "Width", LENGTH_UNITS);
         const height = kit.createUnitField("height", "Height", LENGTH_UNITS);
         const weight = kit.createUnitField("piece-weight", "Weight", WEIGHT_UNITS);
         [length, width, height, weight].forEach((f) => f.field.classList.add("is-required"));
         row.append(qty.element, length.field, width.field, height.field, weight.field);
         const entry = { row, qty, length, width, height, weight };
         if (dimRows.length) {
            // Square × button beside Weight on desktop, "Remove" text under the row
            // on tablets and phones (the CSS shows one or the other)
            const remove = el("button", "jt-dims__remove");
            remove.type = "button";
            remove.setAttribute("aria-label", "Remove this piece");
            remove.innerHTML = `
               <svg class="jt-dims__remove-icon" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12"/></svg>
               <span class="jt-dims__remove-text">Remove</span>`;
            remove.addEventListener("click", () => {
               dimRows.splice(dimRows.indexOf(entry), 1);
               row.remove();
               syncAddButton();
            });
            row.append(remove);
         }
         dimsBox.append(row);
         dimRows.push(entry);
         syncAddButton();
         return entry;
      };

      addPieceButton?.addEventListener("click", () => {
         const entry = addDimRow();
         focusField(entry.length.field);
      });
      if (dimsBox) addDimRow();

      /* ---------- Document upload ----------
         Files can be dropped on the box or picked with UPLOAD. Each file is checked
         (type, size, count), then sent straight to Bubble's file storage with a
         progress bar; the returned URLs are sent as cargo_uploaded_files. The bin
         icon removes a file from the request. */
      const uploadBox = form.querySelector("[data-upload]");
      const uploads = [];

      const fileList = el("ul", "jt-upload__list");
      const uploadInput = el("input", "jt-upload__input");
      uploadInput.type = "file";
      uploadInput.multiple = true;
      uploadInput.accept = FILE_TYPES.join(",");
      uploadInput.hidden = true;

      const readAsBase64 = (file) =>
         new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
         });

      const uploadFile = (entry) => {
         const setProgress = (percent) => {
            entry.bar.style.width = `${percent}%`;
            entry.percent.textContent = `${percent}%`;
         };
         entry.status = "uploading";
         entry.item.classList.remove("is-error");
         // Step 1: create the upload record (the progress bar follows this request)
         const createRecord = (contents) =>
            new Promise((resolve, reject) => {
               const xhr = new XMLHttpRequest();
               entry.xhr = xhr;
               xhr.open("POST", FILE_UPLOAD_URL);
               xhr.setRequestHeader("Content-Type", "application/json");
               xhr.setRequestHeader("Authorization", `Bearer ${FILE_UPLOAD_TOKEN}`);
               xhr.upload.onprogress = (event) => {
                  if (event.lengthComputable) setProgress(Math.min(95, Math.round((event.loaded / event.total) * 95)));
               };
               xhr.onload = () => {
                  let id = "";
                  try {
                     id = JSON.parse(xhr.responseText).id || "";
                  } catch {
                     id = "";
                  }
                  if (xhr.status >= 200 && xhr.status < 300 && id) resolve(id);
                  else reject(new Error(`Upload HTTP ${xhr.status}`));
               };
               xhr.onerror = () => reject(new Error("Network error"));
               xhr.send(JSON.stringify({ file_file: { filename: entry.file.name, contents } }));
            });

         // Step 2: read the record back to get the stored file's URL
         const fetchUrl = (id) =>
            fetch(`${FILE_UPLOAD_URL}/${id}`, { headers: { Authorization: `Bearer ${FILE_UPLOAD_TOKEN}` } })
               .then((response) => {
                  if (!response.ok) throw new Error(`URL HTTP ${response.status}`);
                  return response.json();
               })
               .then((json) => {
                  const url = json?.response?.file_file || "";
                  if (!url) throw new Error("No file URL returned");
                  return url.startsWith("//") ? `https:${url}` : url;
               });

         entry.promise = readAsBase64(entry.file)
            .then(createRecord)
            .then((id) => {
               if (entry.status === "removed") throw new Error("Removed");
               return fetchUrl(id);
            })
            .then((url) => {
               entry.url = url;
               entry.status = "done";
               setProgress(100);
               entry.item.classList.add("is-done");
            })
            .catch((error) => {
               if (entry.status === "removed") return;
               console.error("File upload failed:", error);
               entry.status = "error";
               entry.item.classList.add("is-error");
               entry.percent.textContent = "Failed";
            });
      };

      const addFiles = (files) => {
         const note = uploadBox.querySelector(".jt-upload__note");
         const problems = [];
         [...files].forEach((file) => {
            const ext = `.${file.name.split(".").pop().toLowerCase()}`;
            if (!FILE_TYPES.includes(ext)) return problems.push(`${file.name}: this file type is not accepted.`);
            if (file.size > MAX_FILE_MB * 1024 * 1024) return problems.push(`${file.name}: larger than ${MAX_FILE_MB} MB.`);
            if (uploads.filter((u) => u.status !== "removed").length >= MAX_FILES) {
               return problems.push(`Up to ${MAX_FILES} files can be added.`);
            }
            const item = el("li", "jt-upload__item");
            item.innerHTML = `
               <svg class="jt-upload__icon" width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M10 1H3a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V5l-4-4Z"/><path d="M10 1v4h4M5 9h6M5 12h6"/></svg>
               <div class="jt-upload__main">
                  <span class="jt-upload__name"></span>
                  <span class="jt-upload__track"><span class="jt-upload__bar"></span></span>
               </div>
               <span class="jt-upload__percent">0%</span>
               <button class="jt-upload__remove" type="button" aria-label="Remove file">
                  <svg width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M1 4h14M6 4V2h4v2M3 4l1 13h8l1-13M6.5 8v6M9.5 8v6"/></svg>
               </button>`;
            item.querySelector(".jt-upload__name").textContent = file.name;
            const entry = {
               file,
               item,
               bar: item.querySelector(".jt-upload__bar"),
               percent: item.querySelector(".jt-upload__percent"),
               status: "waiting",
               url: "",
            };
            item.querySelector(".jt-upload__remove").addEventListener("click", () => {
               entry.status = "removed";
               entry.xhr?.abort();
               item.remove();
            });
            uploads.push(entry);
            fileList.append(item);
            uploadFile(entry);
         });
         note.textContent = problems.join(" ");
         note.hidden = !problems.length;
      };

      if (uploadBox) {
         const zone = uploadBox.querySelector(".jt-upload__zone");
         const pickButton = uploadBox.querySelector("[data-upload-pick]");
         const note = el("p", "jt-upload__note");
         note.setAttribute("role", "alert");
         note.hidden = true;
         uploadBox.append(uploadInput, note, fileList);
         pickButton?.addEventListener("click", () => uploadInput.click());
         uploadInput.addEventListener("change", () => {
            addFiles(uploadInput.files);
            uploadInput.value = "";
         });
         ["dragenter", "dragover"].forEach((type) =>
            zone.addEventListener(type, (event) => {
               event.preventDefault();
               zone.classList.add("is-dragging");
            }),
         );
         ["dragleave", "drop"].forEach((type) =>
            zone.addEventListener(type, (event) => {
               event.preventDefault();
               zone.classList.remove("is-dragging");
            }),
         );
         zone.addEventListener("drop", (event) => addFiles(event.dataTransfer?.files || []));
      }

      const activeUploads = () => uploads.filter((u) => u.status !== "removed");

      /* ---------- Phone, country and consent ---------- */
      const initCountry = (field) => {
         const valueEl = field.querySelector(".jt-field__value");
         let chosen = null;
         const list = initSearchList(field, kit, {
            toggle: field.querySelector(".jt-field__box"),
            placeholder: "Search country",
            renderItem: (item, c) => (item.textContent = `${c.code} - ${c.name}`),
            onChoose: (c) => {
               chosen = c;
               kit.setValueText(valueEl, c.name);
            },
         });
         return {
            field,
            get value() {
               return chosen;
            },
            select: (code) => list.select(code),
         };
      };
      const countries = {};
      form.querySelectorAll(".jt-field--country").forEach((field) => {
         countries[field.dataset.name] = initCountry(field);
      });

      const phoneField = form.querySelector(".jt-field--phone");
      const phoneToggle = phoneField.querySelector(".jt-phone__code");
      const phoneFlag = phoneField.querySelector(".jt-phone__flag");
      const phoneDial = phoneField.querySelector(".jt-phone__dial");
      const phoneInput = phoneField.querySelector(".jt-phone__input");
      let phoneCountry = null;
      const phoneList = initSearchList(phoneField, kit, {
         toggle: phoneToggle,
         placeholder: "Search country code",
         renderItem: (item, c) => {
            const flag = el("img", "jt-flag");
            flag.src = flagUrl(c.code);
            flag.alt = "";
            flag.loading = "lazy";
            item.append(flag, el("span", "", `${c.name} (+${c.dial})`));
         },
         onChoose: (c) => {
            phoneCountry = c;
            phoneFlag.src = flagUrl(c.code);
            phoneFlag.alt = c.name;
            phoneDial.textContent = `+${c.dial}`;
            setTimeout(() => phoneInput.focus(), 0);
         },
      });
      phoneList.select(phoneField.dataset.defaultCountry || "US");

      const consent = form.querySelector(".jt-consent__input");
      const submitButton = form.querySelector(".jt-popup__submit");
      const syncConsent = () => {
         submitButton.setAttribute("aria-disabled", String(!consent.checked));
         if (consent.checked) consent.closest(".jt-consent").classList.remove("has-error");
      };
      consent.addEventListener("change", syncConsent);
      syncConsent();

      /* ---------- Fill in from the search bar ----------
         The pickup and destination airports fill their city and airport fields, the
         ready date and the total weight come across too. A new search overwrites a
         value only while it is empty or still the one the last search put there, so
         the user's own edits are never lost. */
      let search = null;
      const autoFilled = {};
      const autoFill = (key, current, next, apply) => {
         if (current && current !== autoFilled[key]) return;
         apply(next);
         autoFilled[key] = next;
      };
      const sameWeight = (a, b) => !!a && !!b && a.kg === b.kg && a.lbs === b.lbs;

      const open = (searchData) => {
         if (searchData) {
            search = searchData;
            autoFill("pickup_city", pickupCity.value, cityOf(searchData.from), (v) => pickupCity.set(v));
            autoFill("destination_city", destinationCity.value, cityOf(searchData.to), (v) => destinationCity.set(v));
            originAirport.set(searchData.from);
            destinationAirport.set(searchData.to);
            const readyKey = readyDate.value ? formatIsoDate(readyDate.value) : "";
            autoFill("ready_date", readyKey, formatIsoDate(searchData.readyDate), () => readyDate.set(searchData.readyDate));
            const weightKey = totalWeight.value ? `${totalWeight.value.kg}/${totalWeight.value.lbs}` : "";
            const nextWeight = searchData.weight ? `${searchData.weight.kg}/${searchData.weight.lbs}` : "";
            if (!sameWeight(totalWeight.value, searchData.weight)) {
               autoFill("total_weight", weightKey, nextWeight, () => totalWeight.set(searchData.weight));
            }
         }
         lastFocus = document.activeElement;
         popup.hidden = false;
         popup.classList.add("is-open");
         document.documentElement.classList.add("jt-popup-lock");
         popup.scrollTop = 0;
         dialog.focus({ preventScroll: true });
      };

      /* ---------- Open / close ----------
         Closes with the X button, a click on the dark backdrop or Escape, and gives
         focus back to the element that opened it. */
      let lastFocus = null;

      const close = () => {
         kit.closeAll();
         popup.classList.remove("is-open");
         popup.hidden = true;
         document.documentElement.classList.remove("jt-popup-lock");
         lastFocus?.focus?.({ preventScroll: true });
      };

      popup.querySelectorAll("[data-popup-close]").forEach((button) => button.addEventListener("click", close));
      popup.addEventListener("mousedown", (event) => {
         if (event.target === popup) close();
      });
      popup.addEventListener("keydown", (event) => {
         if (event.key === "Escape") close();
      });

      /* ---------- Error text under a field ---------- */
      const setFieldError = (field, message) => {
         field.classList.add("has-error");
         let note = field.querySelector(".jt-field__error");
         if (!note) {
            note = el("p", "jt-field__error");
            note.setAttribute("role", "alert");
            field.append(note);
         }
         note.textContent = message;
      };

      const clearFieldError = (field) => {
         field.classList.remove("has-error");
         field.querySelector(".jt-field__error")?.remove();
      };

      /* ---------- Email and phone verification ----------
         Sends the email and the phone (E.164, e.g. +15551234567) to the same Bubble
         workflow the sign-up form uses (Abstract API behind it). If the service cannot
         be reached the request is let through, the same as the sign-up form. */
      const emailInput = textInput("cargo_contact_business_email");
      const emailField = emailInput.closest(".jt-field");
      emailInput.addEventListener("input", () => clearFieldError(emailField));
      phoneInput.addEventListener("input", () => clearFieldError(phoneField));

      /* The number in E.164. When the user already typed an international number
         ("+1 555..." or "001 555..."), it is used as typed instead of adding the
         selected country code a second time. Otherwise leading zeros are dropped
         and the selected code is added in front. */
      const phoneE164 = () => {
         const raw = phoneInput.value.trim();
         const digits = raw.replace(/\D/g, "");
         if (!digits) return "";
         if (raw.startsWith("+")) return `+${digits}`;
         if (digits.startsWith("00")) return `+${digits.replace(/^00/, "")}`;
         return `+${phoneCountry?.dial || ""}${digits.replace(/^0+/, "")}`;
      };

      const verifyEmailPhone = async () => {
         const response = await fetch(VERIFY_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: emailInput.value.trim(), phone: phoneE164() }),
         });
         if (!response.ok) throw new Error(`HTTP ${response.status}`);
         const result = (await response.json())?.response || {};
         return {
            phoneOk: result.phone_valid === true,
            emailOk: result.email_status === "DELIVERABLE" && result.disposable_email !== true,
         };
      };

      /* ---------- Submit ----------
         1. Consent must be ticked.  2. All required fields must be filled.
         3. Uploads must have finished.  4. Email and phone must pass verification.
         5. Build storeData and go to /aircraft. */
      const requiredText = [
         "cargo_contact_first_name",
         "cargo_contact_last_name",
         "cargo_contact_company",
         "cargo_contact_business_email",
      ];

      const validate = () => {
         const missing = [];
         if (!pickupCity.value) missing.push(pickupCity.field);
         if (!destinationCity.value) missing.push(destinationCity.field);
         if (!readyDate.value) missing.push(readyDate.field);
         if (!deliveryDate.value) missing.push(deliveryDate.field);
         if (!deliveryTime.value) missing.push(deliveryTime.field);
         if (!totalPieces.value) missing.push(totalPieces.field);
         if (!totalWeight.value) missing.push(totalWeight.field);
         dimRows.forEach(({ length, width, height, weight }) =>
            [length, width, height, weight].forEach((f) => !f.value && missing.push(f.field)),
         );
         if (handlingBox && !handlingChecks.some((c) => c.checked)) missing.push(handlingBox);
         requiredText.forEach((name) => {
            const input = textInput(name);
            const bad = !input.value.trim() || (input.type === "email" && !input.checkValidity());
            if (bad) missing.push(input.closest(".jt-field"));
         });
         Object.values(countries).forEach((c) => {
            if (c.field.classList.contains("is-required") && !c.value) missing.push(c.field);
         });
         Object.values(selects).forEach((select) => {
            if (select.field.classList.contains("is-required") && !select.value) missing.push(select.field);
         });
         if (phoneInput.value.replace(/\D/g, "").length < 5) missing.push(phoneField);
         missing.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
         missing.forEach((field) => field.classList.add("has-error"));
         return missing;
      };

      const dateStamp = (date) => (date ? new Date(`${formatIsoDate(date)}T00:00:00`).getTime() : "");
      const listOf = (pick) => dimRows.map(pick);

      const getData = () => {
         const weight = totalWeight.value;
         const time = deliveryTime.value;
         return {
            trip_classification: "cargo",
            cargo_pickup_city: pickupCity.value,
            cargo_destination_city: destinationCity.value,
            cargo_ready_date: dateStamp(readyDate.value),
            cargo_required_delivery_date: dateStamp(deliveryDate.value),
            cargo_required_delivery_date_as_text: deliveryDate.value ? formatIsoDate(deliveryDate.value) : "",
            cargo_required_delivery_time_as_text: time ? `${time.value}:00` : "",
            cargo_required_delivery_timezone: time ? time.timezone || "Local" : "",
            cargo_schedule_flexibility: selects.cargo_schedule_flexibility?.value || "",
            cargo_type: selects.cargo_type?.value || "",
            cargo_total_pieces: totalPieces.value || 0,
            cargo_total_weight_kg: weight ? Math.round(weight.kg) : 0,
            cargo_total_weight_lb: weight ? Math.round(weight.lbs) : 0,
            cargo_list_quantity: listOf((r) => r.qty.value),
            cargo_list_length_cm: listOf((r) => r.length.value?.cm ?? 0),
            cargo_list_length_in: listOf((r) => r.length.value?.in ?? 0),
            cargo_list_width_cm: listOf((r) => r.width.value?.cm ?? 0),
            cargo_list_width_in: listOf((r) => r.width.value?.in ?? 0),
            cargo_list_height_cm: listOf((r) => r.height.value?.cm ?? 0),
            cargo_list_height_in: listOf((r) => r.height.value?.in ?? 0),
            cargo_list_weight_kg: listOf((r) => Math.round(r.weight.value?.kg ?? 0)),
            cargo_list_weight_lbs: listOf((r) => Math.round(r.weight.value?.lbs ?? 0)),
            cargo_special_handling: handlingChecks.filter((c) => c.checked).map((c) => c.value),
            cargo_un_number_class_packing: textValue("cargo_un_number_class_packing"),
            cargo_uploaded_files: activeUploads().filter((u) => u.status === "done").map((u) => u.url),
            cargo_contact_first_name: textValue("cargo_contact_first_name"),
            cargo_contact_last_name: textValue("cargo_contact_last_name"),
            cargo_contact_company: textValue("cargo_contact_company"),
            cargo_contact_business_email: textValue("cargo_contact_business_email"),
            cargo_contact_phone: phoneE164(),
            cargo_contact_country: countries.cargo_contact_country?.value?.name || "",
            cargo_how_urgent: selects.cargo_how_urgent?.value || "",
            cargo_is_this_recurring_shipment: selects.cargo_is_this_recurring_shipment?.value || "",
         };
      };

      let busy = false;
      const submitLabel = submitButton.textContent;
      const setBusy = (text) => {
         busy = !!text;
         submitButton.textContent = text || submitLabel;
         if (text) submitButton.setAttribute("aria-busy", "true");
         else submitButton.removeAttribute("aria-busy");
      };

      form.addEventListener("submit", async (event) => {
         event.preventDefault();
         if (busy) return;
         kit.closeAll();
         if (!consent.checked) {
            consent.closest(".jt-consent").classList.add("has-error");
            consent.closest(".jt-consent").scrollIntoView({ block: "center", behavior: "smooth" });
            consent.focus({ preventScroll: true });
            return;
         }
         const missing = validate();
         if (missing.length) {
            missing[0].scrollIntoView({ block: "center", behavior: "smooth" });
            if (missing[0] === phoneField) phoneInput.focus({ preventScroll: true });
            else if (missing[0] === handlingBox) handlingChecks[0]?.focus({ preventScroll: true });
            else focusField(missing[0]);
            return;
         }

         // Files still uploading are waited for; a failed file stops the request
         if (activeUploads().some((u) => u.status === "uploading")) {
            setBusy("Uploading files...");
            await Promise.all(activeUploads().map((u) => u.promise));
            setBusy("");
         }
         const failed = activeUploads().find((u) => u.status === "error");
         if (failed) {
            failed.item.scrollIntoView({ block: "center", behavior: "smooth" });
            uploadBox.querySelector(".jt-upload__note").textContent =
               `${failed.file.name} could not be uploaded. Remove it or try adding it again.`;
            uploadBox.querySelector(".jt-upload__note").hidden = false;
            return;
         }

         setBusy("Checking...");
         try {
            const { emailOk, phoneOk } = await verifyEmailPhone();
            if (!phoneOk) setFieldError(phoneField, "Please enter a valid phone number.");
            if (!emailOk) setFieldError(emailField, "Please enter a valid email.");
            if (!phoneOk || !emailOk) {
               const first = !emailOk ? emailField : phoneField;
               first.scrollIntoView({ block: "center", behavior: "smooth" });
               (first === phoneField ? phoneInput : emailInput).focus({ preventScroll: true });
               return;
            }
         } catch (error) {
            console.error("Email / phone verification failed:", error);
         } finally {
            setBusy("");
         }

         const data = getData();
         const store = buildStoreData(
            {
               from: originAirport.value || search.from,
               to: destinationAirport.value || search.to,
               readyDate: readyDate.value || search.readyDate,
            },
            data,
         );
         console.log("Cargo popup storeData:", store);
         const submitEvent = new CustomEvent("jt-popup:submit", {
            detail: { data, store },
            bubbles: true,
            cancelable: true,
         });
         if (popup.dispatchEvent(submitEvent)) goToResults(store, popup.dataset.resultsUrl || RESULTS_URL);
      });

      popup.jtPopup = { open, close, getData };
      return popup.jtPopup;
   }

   /* =========================================================
      Search submit
      Any search bar on the page opens the (single) Cargo popup.
      ========================================================= */
   document.addEventListener("jt-search:submit", (event) => {
      const popup = document.querySelector(".jt-popup");
      if (popup) initCargoPopup(popup).open(event.detail);
   });

   /* ---------- Start ----------
      Sets up every search bar and popup on the page once the DOM is ready.
      window.JettlyCargoSearch lets bars added later be set up by hand. */
   const initAll = () => {
      document.querySelectorAll(".jt-search").forEach(initSearchBar);
      document.querySelectorAll(".jt-popup").forEach(initCargoPopup);
   };
   if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAll);
   else initAll();
   window.JettlyCargoSearch = { init: initSearchBar, initPopup: initCargoPopup, initAll };
})();
