/* =========================================================
   Jettly Medevac Charter search

   Runs the Medevac Charter landing page:
   - Every <form class="jt-search"> becomes a search bar with Current Location,
     Destination, When and Transport Requirement (one way only). Each bar has its
     own state, so several bars on one page never affect each other.
   - Submitting a bar opens the Medevac popup (.jt-popup) with the bar's values filled
     in. The popup collects the patient, requirement and contact details, verifies
     the email and phone through Bubble, saves everything to sessionStorage
     (storeData) and sends the user to /aircraft, where search_v1.8.js calls
     webflow_one_way_flight with the medevac_ parameters.
   ========================================================= */
(() => {

   /* ---------- Settings ----------
      Algolia airport index, the results page, the Bubble email/phone verification
      workflow and the fixed lists used by the fields (recommended places, time zones). */
   const ALGOLIA_APP_ID = "ZSPO7HB4MN";
   const ALGOLIA_SEARCH_KEY = "2a3621a18dca4f1fb757e9ddaea72440";
   // Location index. Hospitals will get their own index later; swap the name here.
   const ALGOLIA_INDEX = "Airports";
   const LOCATION_PLACEHOLDER = "Airport, city or hospital";

   const RESULTS_URL = "/aircraft";

   const VERIFY_URL = "https://operators-dashboard.bubbleapps.io/api/1.1/wf/email_phone_verification";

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


   /* ---------- Medevac lists ----------
      When choices, Transport Requirement options (sent as medevac_transport_requirement)
      and what each Transport Requirement pre-selects in the popup. */
   const WHEN_OPTIONS = [
      { key: "asap", label: "As Soon As Possible" },
      { key: "today", label: "Today" },
      { key: "tomorrow", label: "Tomorrow" },
      { key: "date", label: "Select Date" },
   ];

   const TRANSPORT_OPTIONS = [
      "Air Ambulance / Medical Aircraft",
      "Stretcher Required",
      "Medical Escort on Aircraft",
      "Ambulatory Passenger",
      "Not Sure",
   ];

   const TRANSPORT_PRESETS = {
      "Stretcher Required": { medevac_patient_mobility: "Stretcher" },
      "Ambulatory Passenger": { medevac_patient_mobility: "Walking independently" },
      "Medical Escort on Aircraft": { medevac_medical_support_requirement: "Medical escort" },
      "Not Sure": { medevac_medical_support_requirement: "Not sure / require recommendation" },
   };

   // Departure time sent with the search: today's date and the current time for
   // ASAP / Today, otherwise this time (midnight) on the chosen day.
   const DEFAULT_DEPARTURE_TIME = "00:00";

   /* ---------- Helpers ----------
      Date formatting, element creation, the 30-minute time list, the shared Algolia
      index and the conversion of an Algolia hit into the airport object the fields use.
      The airport object keeps the same values as the homepage search (hm_v1.1.js). */
   const pad = (n) => String(n).padStart(2, "0");
   const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
   const sameDay = (a, b) => !!a && !!b && a.getTime() === b.getTime();
   const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
   const formatDisplayDate = (d) => `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
   const formatApiDate = (d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
   const formatIsoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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
      field, the second search bar, the popup) shows the saved results instantly.
      The recommended places are fetched as soon as a location dropdown opens, so
      clicking one of them shows its airports without waiting. */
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
      Builds the location and When fields and handles opening and closing their
      dropdowns. The search bar and the Medevac popup each get their own kit,
      so dropdowns in one never open, close or change the other.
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

      /* ---------- Location field (Current Location / Destination / Nearest Airport) ----------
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

      /* ---------- When field ----------
         As Soon As Possible, Today, Tomorrow or Select Date. Select Date opens the
         "Pick a ready date" calendar under the list; the other choices close the
         dropdown straight away. */
      const createWhenField = (label = "When") => {
         const { field, value: valueEl } = makeFieldShell("when", label);
         const dropdown = el("div", "jt-dd jt-dd--when");
         const list = el("div", "jt-when__list");
         const cal = el("div", "jt-when__cal");
         const scroll = el("div", "jt-cal__scroll");
         const done = el("button", "jt-dd__done", "Done");
         done.type = "button";
         cal.append(el("p", "jt-cal__eyebrow", "Departing"), el("p", "jt-cal__title", "Pick a ready date"), scroll, done);
         cal.hidden = true;
         dropdown.append(list, cal);
         field.append(dropdown);

         let choice = null;
         let pickedDate = null;

         const show = () => {
            const option = WHEN_OPTIONS.find((o) => o.key === choice);
            if (!option) return setValueText(valueEl, "");
            if (choice === "date") return setValueText(valueEl, pickedDate ? formatDisplayDate(pickedDate) : "");
            setValueText(valueEl, option.label);
         };

         const renderDays = () =>
            renderCalendar(scroll, {
               min: startOfDay(new Date()),
               selected: pickedDate,
               onPick: (date) => {
                  pickedDate = date;
                  field.classList.remove("has-error");
                  show();
               },
            });

         const choose = (key, { close = true } = {}) => {
            choice = key;
            [...list.children].forEach((item) => item.classList.toggle("is-selected", item.dataset.key === key));
            cal.hidden = key !== "date";
            if (key === "date") {
               renderDays();
            } else {
               field.classList.remove("has-error");
               if (close) closeField(field);
            }
            show();
         };

         WHEN_OPTIONS.forEach((option) => {
            const item = el("button", "jt-when__option");
            item.type = "button";
            item.dataset.key = option.key;
            item.append(el("span", "jt-when__check"), el("span", "", option.label));
            item.addEventListener("click", () => choose(option.key));
            list.append(item);
         });

         field.jtOnOpen = () => {
            if (choice === "date") {
               renderDays();
               const target = scroll.querySelector(".is-selected");
               scroll.scrollTop = target ? target.closest(".jt-cal__month").offsetTop - scroll.offsetTop : 0;
            }
         };

         done.addEventListener("click", () => closeField(field));

         return {
            field,
            get value() {
               if (!choice) return null;
               if (choice === "date") return pickedDate ? { choice, date: pickedDate } : null;
               const date = startOfDay(new Date());
               if (choice === "tomorrow") date.setDate(date.getDate() + 1);
               return { choice, date };
            },
            set(value) {
               pickedDate = value?.choice === "date" ? value.date : null;
               if (value?.choice) choose(value.choice, { close: false });
               else {
                  choice = null;
                  [...list.children].forEach((item) => item.classList.remove("is-selected"));
                  show();
               }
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
         (field.querySelector("input") || field.querySelector(".jt-field__box"))?.focus();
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
         createWhenField,
      };
   }

   /* ---------- Moves focus to the first input or button of a field ---------- */
   const focusField = (field) =>
      (field.querySelector("input, textarea") || field.querySelector(".jt-field__box"))?.focus();


   /* =========================================================
      Popup lists
      Country list (ISO code + dialling code, names come from the browser),
      the flag images and the search icon.
      ========================================================= */
   const COUNTRY_CODES =
      "AF93 AX358 AL355 DZ213 AS1 AD376 AO244 AI1 AQ672 AG1 AR54 AM374 AW297 AU61 AT43 AZ994 BS1 BH973 BD880 BB1 BY375 BE32 BZ501 BJ229 BM1 BT975 BO591 BQ599 BA387 BW267 BR55 IO246 VG1 BN673 BG359 BF226 BI257 KH855 CM237 CA1 CV238 KY1 CF236 TD235 CL56 CN86 CX61 CC61 CO57 KM269 CG242 CD243 CK682 CR506 CI225 HR385 CU53 CW599 CY357 CZ420 DK45 DJ253 DM1 DO1 EC593 EG20 SV503 GQ240 ER291 EE372 SZ268 ET251 FK500 FO298 FJ679 FI358 FR33 GF594 PF689 GA241 GM220 GE995 DE49 GH233 GI350 GR30 GL299 GD1 GP590 GU1 GT502 GG44 GN224 GW245 GY592 HT509 HN504 HK852 HU36 IS354 IN91 ID62 IR98 IQ964 IE353 IM44 IL972 IT39 JM1 JP81 JE44 JO962 KZ7 KE254 KI686 XK383 KW965 KG996 LA856 LV371 LB961 LS266 LR231 LY218 LI423 LT370 LU352 MO853 MG261 MW265 MY60 MV960 ML223 MT356 MH692 MQ596 MR222 MU230 YT262 MX52 FM691 MD373 MC377 MN976 ME382 MS1 MA212 MZ258 MM95 NA264 NR674 NP977 NL31 NC687 NZ64 NI505 NE227 NG234 NU683 NF672 KP850 MK389 MP1 NO47 OM968 PK92 PW680 PS970 PA507 PG675 PY595 PE51 PH63 PN64 PL48 PT351 PR1 QA974 RE262 RO40 RU7 RW250 BL590 SH290 KN1 LC1 MF590 PM508 VC1 WS685 SM378 ST239 SA966 SN221 RS381 SC248 SL232 SG65 SX1 SK421 SI386 SB677 SO252 ZA27 KR82 SS211 ES34 LK94 SD249 SR597 SJ47 SE46 CH41 SY963 TW886 TJ992 TZ255 TH66 TL670 TG228 TK690 TO676 TT1 TN216 TR90 TM993 TC1 TV688 UG256 UA380 AE971 GB44 US1 UY598 UZ998 VU678 VA39 VE58 VN84 VI1 WF681 EH212 YE967 ZM260 ZW263";

   let countries = null;
   const getCountries = () => {
      if (countries) return countries;
      let names = null;
      try {
         names = new Intl.DisplayNames(["en"], { type: "region" });
      } catch {
         names = null;
      }
      countries = COUNTRY_CODES.split(" ")
         .map((item) => {
            const code = item.slice(0, 2);
            return { code, dial: item.slice(2), name: names?.of(code) || code };
         })
         .sort((a, b) => a.name.localeCompare(b.name));
      return countries;
   };

   const flagUrl = (code) => `https://flagcdn.com/w40/${code.toLowerCase()}.png`;

   // Algolia stores some countries in short form ("USA"); map them to the list names
   const COUNTRY_ALIASES = { usa: "US", "united states": "US", uk: "GB", "united kingdom": "GB", uae: "AE" };
   const countryCodeFor = (name = "") => {
      const key = name.trim().toLowerCase();
      if (!key) return null;
      if (COUNTRY_ALIASES[key]) return COUNTRY_ALIASES[key];
      return getCountries().find((c) => c.name.toLowerCase() === key)?.code || null;
   };

   const SEARCH_ICON =
      '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="4.6"/><path d="m9.5 9.5 3 3"/></svg>';

   /* ---------- Plain dropdown ----------
      Transport Requirement, Timing, Patient Mobility, Medical Support, Relationship
      and Organization.
      The picked option gets the selected style (check icon) and can be chosen with
      the mouse or the keyboard. */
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
      it to webflow_one_way_flight. Passengers are the patient plus companions. Any
      medevac_ keys in data are copied in, and search_v1.8.js adds them to the body. */
   const departureTime = (when) => {
      if (when.choice !== "asap" && when.choice !== "today") return { date: when.date, time: DEFAULT_DEPARTURE_TIME };
      const t = new Date();
      return { date: startOfDay(t), time: `${pad(t.getHours())}:${pad(t.getMinutes())}` };
   };

   const buildStoreData = ({ from, to, when, pax }, data = {}) => {
      const { date, time } = departureTime(when);
      const timeAsText = `${time}:00`;
      const store = {
         way: "one way",
         fromId: from.id,
         toId: to.id,
         dateAsText: formatIsoDate(date),
         timeAsText,
         pax: String(pax),
         appDate: formatIsoDate(date),
         timeStamp: new Date(`${formatIsoDate(date)}T${timeAsText}`).getTime(),
         formIdInput: from.allFields || from.label,
         toIdInput: to.allFields || to.label,
         fromShortName: from.shortName || from.name,
         toShortName: to.shortName || to.name,
         isFromNearby: "No",
         isToNearby: "No",
         trip_classification: "medevac",
      };
      Object.keys(data)
         .filter((key) => key.startsWith("medevac_"))
         .forEach((key) => (store[key] = data[key]));
      return store;
   };

   /* ---------- Go to the results page ----------
      Saves the search to recent searches (trip only, never the patient or contact
      details), saves storeData to sessionStorage and opens the results page. */
   const goToResults = (store, url = RESULTS_URL) => {
      const recent = Object.fromEntries(Object.entries(store).filter(([key]) => !key.startsWith("medevac_")));
      const list = JSON.parse(localStorage.getItem("recentSearch") || "[]");
      list.unshift(recent);
      localStorage.setItem("recentSearch", JSON.stringify(list.slice(0, 5)));
      localStorage.removeItem("aircraft_details");
      sessionStorage.setItem("storeData", JSON.stringify(store));
      window.location.href = url;
   };

   /* =========================================================
      Search bar
      Current Location, Destination, When and Transport Requirement, one way only
      (the medevac_ parameters exist only on webflow_one_way_flight). Submitting a
      valid bar fires "jt-search:submit"; the listener at the bottom of this file
      opens the Medevac popup with the bar's values.
      ========================================================= */
   function initSearchBar(root) {
      if (root.jtSearch) return;
      const kit = createFieldKit(root);
      const rowBox = root.querySelector(".jt-search__fields");

      const from = kit.createLocationField("from", "Current Location", null, LOCATION_PLACEHOLDER);
      const to = kit.createLocationField("to", "Destination", null, LOCATION_PLACEHOLDER);
      const when = kit.createWhenField("When");
      const transportField = buildSelectField("transport", "Transport Requirement", TRANSPORT_OPTIONS);
      const transport = initSelect(transportField, kit);

      const row = el("div", "jt-trip-row");
      row.append(from.field, to.field, when.field, transportField);
      rowBox.append(row);
      root.dataset.trip = "one_way";

      const validate = () => {
         const missing = [];
         if (!from.value) missing.push(from.field);
         if (!to.value) missing.push(to.field);
         if (!when.value) missing.push(when.field);
         if (!transport.value) missing.push(transportField);
         missing.forEach((field) => field.classList.add("has-error"));
         return missing;
      };

      const getData = () => ({
         from: from.value,
         to: to.value,
         when: when.value,
         transport: transport.value,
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

   /* ---------- Plain dropdown built in script ----------
      Same markup as the popup dropdowns in the HTML, so initSelect() can run it. */
   function buildSelectField(modifier, label, options) {
      const field = el("div", `jt-field jt-select jt-field--${modifier}`);
      field.dataset.name = modifier;
      const box = el("button", "jt-field__box");
      box.type = "button";
      box.setAttribute("aria-expanded", "false");
      box.append(el("span", "jt-field__label", label), el("span", "jt-field__value is-placeholder", "Select"));
      const list = el("ul", "jt-dd jt-dd--select");
      list.setAttribute("role", "listbox");
      options.forEach((option) => list.append(el("li", "jt-option", option)));
      field.append(box, list);
      return field;
   }

   /* =========================================================
      Medevac popup
      Opens with the search bar's values filled in (nearest airports, city, country,
      timing and, where it maps, mobility or medical support), collects the patient,
      requirement and contact details and, on submit, verifies the email and phone
      before going to /aircraft. A cancelable "jt-popup:submit" event fires first;
      preventDefault() on it keeps the user on the page (useful while testing).
      ========================================================= */
   function initMedevacPopup(popup) {
      if (popup.jtPopup) return popup.jtPopup;
      const form = popup.querySelector(".jt-popup__form");
      const dialog = popup.querySelector(".jt-popup__dialog");
      const kit = createFieldKit(form);

      /* ---------- Fields ----------
         Plain dropdowns (keyed by data-name), the two location blocks (text inputs,
         country lists and Algolia nearest-airport fields), other requirements,
         companion counter, phone, contact country and the consent checkbox that
         keeps the submit button inactive until it is ticked. */
      const selects = {};
      form.querySelectorAll(".jt-select").forEach((field) => {
         selects[field.dataset.name] = initSelect(field, kit);
      });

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

      const airports = {};
      form.querySelectorAll("[data-airport-slot]").forEach((slot) => {
         const key = slot.dataset.airportSlot;
         const airport = kit.createLocationField(`airport-${key}`, slot.dataset.label || "Nearest Airport if known", null, "Search airport");
         slot.replaceWith(airport.field);
         airports[key] = airport;
      });

      const textInput = (name) => form.querySelector(`[name="${name}"]`);
      const textValue = (name) => textInput(name)?.value.trim() || "";

      form.querySelectorAll(".jt-field--text").forEach((field) => {
         const control = field.querySelector("input, textarea");
         control.setAttribute("aria-label", field.querySelector(".jt-field__label").textContent);
         control.addEventListener("input", () => field.classList.remove("has-error"));
      });

      // Other requirements: the text box shows while "Other" is ticked
      const checks = [...form.querySelectorAll('[name="medevac_other_medical_requirements"]')];
      const otherCheck = checks.find((c) => c.value === "Other");
      const otherBox = form.querySelector(".jt-other-text");
      const syncOther = () => (otherBox.hidden = !otherCheck?.checked);
      otherCheck?.addEventListener("change", syncOther);
      syncOther();

      // Companion passengers counter (0 or more)
      const counter = form.querySelector(".jt-counter");
      const counterValue = counter.querySelector(".jt-counter__value");
      const counterMinus = counter.querySelector('[data-step="-1"]');
      let companions = Number(counter.dataset.start || 0);
      const setCompanions = (n) => {
         companions = Math.max(0, n);
         counterValue.textContent = companions;
         counterMinus.disabled = companions <= 0;
      };
      counter.querySelectorAll("[data-step]").forEach((b) =>
         b.addEventListener("click", () => setCompanions(companions + Number(b.dataset.step))),
      );
      setCompanions(companions);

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
         Each picked airport fills its block: nearest airport, city and country
         (the hospital name is left for the user). When maps to Timing, and the
         Transport Requirement pre-selects Patient Mobility or Medical Support where
         it clearly matches. Everything stays editable. */
      let search = null;

      /* A new search overwrites a value only while it is empty or still the one
         the last search put there, so the user's own edits are never lost but an
         old city, country, timing or preset does not stay behind. */
      const autoFilled = {};
      const autoFill = (key, current, next, apply) => {
         if (current && current !== autoFilled[key]) return;
         apply(next);
         autoFilled[key] = next;
      };

      const fillBlock = (key, airport) => {
         if (!airport) return;
         airports[key].set(airport);
         const city = textInput(`medevac_${key}_city`);
         if (city) {
            autoFill(`${key}_city`, city.value.trim(), airport.city || "", (value) => {
               city.value = value;
               city.closest(".jt-field")?.classList.remove("has-error");
            });
         }
         const code = countryCodeFor(airport.country);
         const country = countries[`medevac_${key}_country`];
         if (code && country) autoFill(`${key}_country`, country.value?.code, code, (value) => country.select(value));
      };

      const open = (searchData) => {
         if (searchData) {
            search = searchData;
            fillBlock("current", searchData.from);
            fillBlock("destination", searchData.to);
            const timing = searchData.when?.choice === "asap" ? "ASAP" : "Specific date/time";
            const timingSelect = selects.medevac_timing;
            autoFill("medevac_timing", timingSelect.value, timing, (value) => timingSelect.choose(value));
            // Fields a preset can set; one the new transport does not cover is cleared
            // if the previous search had set it and the user did not change it.
            const preset = TRANSPORT_PRESETS[searchData.transport] || {};
            new Set(Object.values(TRANSPORT_PRESETS).flatMap(Object.keys)).forEach((name) => {
               if (selects[name]) autoFill(name, selects[name].value, preset[name] || "", (value) => selects[name].choose(value));
            });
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
      const emailInput = textInput("medevac_contact_email");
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
         3. Email and phone must pass verification.  4. Build storeData and go to /aircraft. */
      const requiredText = [
         "medevac_current_hospital_facility",
         "medevac_destination_hospital_facility",
         "medevac_contact_first_name",
         "medevac_contact_last_name",
         "medevac_contact_email",
      ];

      const validate = () => {
         const missing = [];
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
         if (otherCheck?.checked && !textValue("medevac_other_requirements")) missing.push(otherBox);
         missing.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
         missing.forEach((field) => field.classList.add("has-error"));
         if (!consent.checked) {
            consent.closest(".jt-consent").classList.add("has-error");
            missing.push(consent.closest(".jt-consent"));
         }
         return missing;
      };

      const getData = () => ({
         trip_classification: "medevac",
         medevac_current_hospital_facility: textValue("medevac_current_hospital_facility"),
         medevac_current_city: textValue("medevac_current_city"),
         medevac_current_country: countries.medevac_current_country?.value?.name || "",
         medevac_current_nearest_airport_id: (airports.current.value || search?.from)?.id || "",
         medevac_destination_hospital_facility: textValue("medevac_destination_hospital_facility"),
         medevac_destination_city: textValue("medevac_destination_city"),
         medevac_destination_country: countries.medevac_destination_country?.value?.name || "",
         medevac_destination_nearest_airport_id: (airports.destination.value || search?.to)?.id || "",
         medevac_transport_requirement: search?.transport || "",
         medevac_timing: selects.medevac_timing?.value || "",
         medevac_patient_mobility: selects.medevac_patient_mobility?.value || "",
         medevac_medical_support_requirement: selects.medevac_medical_support_requirement?.value || "",
         medevac_other_medical_requirements: checks.filter((c) => c.checked).map((c) => c.value),
         medevac_other_requirements: otherCheck?.checked ? textValue("medevac_other_requirements") : "",
         medevac_companion_passengers: companions,
         medevac_contact_first_name: textValue("medevac_contact_first_name"),
         medevac_contact_last_name: textValue("medevac_contact_last_name"),
         medevac_contact_releationship_to_patient: selects.medevac_contact_releationship_to_patient?.value || "",
         medevac_contact_phone: phoneE164(),
         medevac_contact_email: textValue("medevac_contact_email"),
         medevac_contact_country: countries.medevac_contact_country?.value?.name || "",
         medevac_contact_preferred_contact: form.querySelector('[name="medevac_contact_preferred_contact"]:checked')?.value || "",
         medevac_contact_organization: selects.medevac_contact_organization?.value || "",
      });

      let busy = false;
      const submitLabel = submitButton.textContent;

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
            if (missing[0].classList.contains("jt-consent")) consent.focus({ preventScroll: true });
            else if (missing[0] === phoneField) phoneInput.focus({ preventScroll: true });
            else focusField(missing[0]);
            return;
         }

         busy = true;
         submitButton.textContent = "Checking...";
         submitButton.setAttribute("aria-busy", "true");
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
            busy = false;
            submitButton.textContent = submitLabel;
            submitButton.removeAttribute("aria-busy");
         }

         const data = getData();
         const store = buildStoreData(
            {
               from: airports.current.value || search.from,
               to: airports.destination.value || search.to,
               when: search.when,
               pax: 1 + companions,
            },
            data,
         );
         console.log("Medevac popup storeData:", store);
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
      Any search bar on the page opens the (single) Medevac popup.
      ========================================================= */
   document.addEventListener("jt-search:submit", (event) => {
      const popup = document.querySelector(".jt-popup");
      if (popup) initMedevacPopup(popup).open(event.detail);
   });

   /* ---------- Start ----------
      Sets up every search bar and popup on the page once the DOM is ready.
      window.JettlyMedevacSearch lets bars added later be set up by hand. */
   const initAll = () => {
      document.querySelectorAll(".jt-search").forEach(initSearchBar);
      document.querySelectorAll(".jt-popup").forEach(initMedevacPopup);
   };
   if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAll);
   else initAll();
   window.JettlyMedevacSearch = { init: initSearchBar, initPopup: initMedevacPopup, initAll };
})();
