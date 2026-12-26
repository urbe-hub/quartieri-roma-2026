  // ======================================================================
  // Vista 3D (inlinato dal build dentro lo script della 2D, da vista-3d/aggancio.js).
  // Qui solo il tasto 2D/3D, il caricatore e il contratto con window.Vista3D: MapLibre
  // e il modulo (dist/3d/) si scaricano al primo "3D" o, senza hash, al primo caricamento
  // (si parte in 3D, vedi in fondo). Le tile OSM della 2D solo con la 2D a vista (base2D).
  // La 3D riceve i dati gia' decodificati e la selezione corrente; cio' che si sceglie
  // in 3D resta "pendente" e si applica alla 2D quando si torna in 2D.
  // Hash: #3d, #3d/<codice area>, #3d/municipio-<n>, #3d/via=<nome>, #3d/15 e
  // #3d/15=<lat>,<lon>[,bici] (la lente 15 minuti in 3D), #3d/ciclabili e #3d/ciclabili=grab
  // o =<tratta> (la lente Ciclabili in 3D), #3d/trasporti[=<resto della 2D>] (la lente Trasporti
  // in 3D: #3d/trasporti=linea:64&vivo, =fermata:<palina>, =copertura, =area:<codice>),
  // #3d/acqua[=punto:<f|c><id> | =vicino] (la lente Acqua in 3D), #3d/caldo[=verde][,area:<codice>]
  // (la lente Caldo in 3D). Convive con #<codice>, #via=,
  // #15=, #ciclabili, #trasporti, #acqua, #caldo (che aprono la 2D).
  // Cronologia: entrare in 3D col tasto aggiunge UNA voce (pushState); le scelte dentro
  // la 3D la riscrivono (replaceState). "Indietro" e il tasto 2D tornano alla voce di
  // prima, quindi la 3D non crea voci doppie e "Indietro" non esce dal sito.
  (function () {
    var gruppoEl = document.getElementById("vista-dd");
    if (!gruppoEl) return;
    var btn2d = gruppoEl.querySelector('[data-vista="2d"]'), btn3d = gruppoEl.querySelector('[data-vista="3d"]');
    var contenitore = null, aperta = false, pendente = null, caricamento = null;
    var stiliAggiunti = false, giroApertura = 0;
    var compattoDa3D = false, ritornoApplica = false, muni2D = "", areaServizi = null;
    // l'URL della voce 2D lasciata col tasto 3D: tornandoci con l'indietro del browser la
    // scelta fatta in 3D arriva alla 2D come col tasto 2D (chiudi3d(true), hashchange)
    var hashIngresso = null;
    // la lente della 3D: "quartieri" (la 3D di sempre), "15" (i 15 minuti in 3D), "ciclabili"
    // (le piste del Biciplan in 3D), "trasporti" (linee, fermate e mezzi in 3D), "acqua"
    // (fontanelle e case dell'acqua in 3D) o "caldo" (le aree colorate in 3D), vedi sotto
    var lente3d = "quartieri";
    // il livello da cui si e' entrati nell'area della 3D (municipio o Roma): la x della
    // scheda e un tipo spento ci tornano, come deseleziona della 2D col suo menu
    var origine = { tipo: "roma" };
    var HASH_3D = /^3d(?:\/(.+))?$/;

    function webglDisponibile() {
      try {
        var c = document.createElement("canvas");
        var gl = window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"));
        if (!gl) return false;
        var lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
        return true;
      } catch (e) { return false; }
    }
    // L'hash decodificato; un'escape malformata (link troncato) vale come hash vuoto.
    function leggiHash() {
      try { return decodeURIComponent((location.hash || "").replace(/^#/, "")); } catch (e) { return ""; }
    }
    function selDaHash() {
      var m = HASH_3D.exec(leggiHash());
      if (!m) return null;
      if (!m[1]) return { tipo: "roma" };
      var m15 = /^15(?:=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(,bici)?)?$/.exec(m[1]);
      if (m15) {
        var la = parseFloat(m15[1]), lo = parseFloat(m15[2]), ok = isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
        return { tipo: "15", punto: ok ? L.latLng(la, lo) : null, modo: ok ? (m15[3] ? "bici" : "piedi") : null };
      }
      var mc = /^ciclabili(?:=(.+))?$/.exec(m[1]);
      if (mc) return { tipo: "ciclabili", resto: mc[1] || "" };
      var mt = /^trasporti(?:=(.+))?$/.exec(m[1]);
      if (mt) return { tipo: "trasporti", resto: mt[1] || "" };
      var ma = /^acqua(?:=(.+))?$/.exec(m[1]);
      if (ma) return { tipo: "acqua", resto: ma[1] || "" };
      var mcv = /^caldo(?:=(.+))?$/.exec(m[1]);
      if (mcv) return { tipo: "caldo", resto: mcv[1] || "" };
      var mm = /^municipio-(\d+)$/.exec(m[1]);
      if (mm) return { tipo: "municipio", arabo: parseInt(mm[1], 10) };
      var mv = /^via=(.+)$/.exec(m[1]);
      if (mv) return { tipo: "via", nome: mv[1] };
      return { tipo: "area", codice: m[1] };
    }
    // con una via aperta, un'area che la via attraversa scrive la via (come la 2D); nella lente
    // 15 minuti il punto, come #15= della 2D
    function hashDi(s) {
      if (lente3d === "15") {
        var p = q15.attivo && q15.marker ? q15.marker.getLatLng() : null;
        return "#3d/15" + (p ? "=" + p.lat.toFixed(4) + "," + p.lng.toFixed(4) + (q15.modo === "bici" ? ",bici" : "") : "");
      }
      if (lente3d === "ciclabili") return "#3d/" + hashCicl().slice(1);
      if (lente3d === "trasporti") return "#3d/" + (lente === "trasporti" ? tpHash() : "#trasporti").slice(1);
      if (lente3d === "acqua") return "#3d/" + (lente === "acqua" ? aqHash() : "#acqua").slice(1);
      if (lente3d === "caldo") return "#3d/" + (lente === "caldo" ? cvHash() : "#caldo").slice(1);
      return "#3d" + (s.tipo === "area" ? "/" + (inVia(s) ? "via=" + encodeURIComponent(viaAttiva.via.nome) : encodeURIComponent(s.codice)) :
        (s.tipo === "municipio" ? "/municipio-" + s.arabo : ""));
    }
    function scriviHash(s, nuovaVoce) {
      var h = hashDi(s);
      if (nuovaVoce && history.pushState) history.pushState({ v3d: true }, "", h);
      else if (history.replaceState) history.replaceState(history.state, "", h);
    }
    function pulisciHash() { if (history.replaceState) history.replaceState(null, "", location.pathname + location.search); }
    function hash2D() {
      if (!history.replaceState) return;
      if (selectedEntry && inVia({ tipo: "area", codice: selectedEntry.feature.properties.codice })) history.replaceState(null, "", "#via=" + encodeURIComponent(viaAttiva.via.nome));
      else if (selectedEntry) history.replaceState(null, "", "#" + encodeURIComponent(selectedEntry.feature.properties.codice || ""));
      else pulisciHash();
    }
    function voceNostra() { return !!(history.state && history.state.v3d); }
    function selezione2D() {
      if (selectedEntry) return { tipo: "area", codice: selectedEntry.feature.properties.codice };
      if (activeMunicipio) return { tipo: "municipio", arabo: parseInt(activeMunicipio, 10) };
      return { tipo: "roma" };
    }
    function segna(in3d) {
      base2D(!in3d);   // le tile OSM solo con la 2D a vista (template, base2D)
      btn2d.setAttribute("aria-pressed", String(!in3d));
      btn3d.setAttribute("aria-pressed", String(in3d));
    }

    // Prova pigra: al caricamento basta che il browser conosca WebGL (nessun contesto
    // creato); il contesto vero si prova al primo "3D".
    if (!window.WebGLRenderingContext) {
      gruppoEl.hidden = true;
      if (selDaHash()) { pulisciHash(); setTimeout(function () { avviso("La vista 3D non è disponibile su questo dispositivo: ecco la mappa."); }, 800); }
      return;
    }
    gruppoEl.hidden = false;
    var webglProvato = false;

    // Su telefono il tasto sta nella barra in alto sulla mappa, a destra della ricerca
    // (cornice del telefono); su desktop nella barra delle statistiche,
    // prima di "Cos'e'" (che collocaCornice, registrata prima, ha gia' riportato li').
    var aboutBtn = document.getElementById("about-btn"), mqTelefono = window.matchMedia(window.MAPPA_MQ_TELEFONO || "(max-width: 720px)");
    function collocaTasto() {
      if (mqTelefono.matches) { if (gruppoEl.parentNode.id !== "barra-mappa") document.getElementById("barra-mappa").appendChild(gruppoEl); }
      else if (gruppoEl.nextElementSibling !== aboutBtn) aboutBtn.parentNode.insertBefore(gruppoEl, aboutBtn);
    }
    collocaTasto();
    if (mqTelefono.addEventListener) mqTelefono.addEventListener("change", collocaTasto);
    else if (mqTelefono.addListener) mqTelefono.addListener(collocaTasto);

    // MapLibre e il modulo in parallelo, eseguiti in ordine (async=false).
    function carica() {
      if (caricamento) return caricamento;
      // i fogli di stile si aggiungono una volta sola, anche dopo un tentativo fallito
      if (!stiliAggiunti) {
        stiliAggiunti = true;
        ["3d/maplibre-gl.css", "3d/vista-3d.css"].forEach(function (href) {
          var l = document.createElement("link"); l.rel = "stylesheet"; l.href = conVersione(href, /maplibre/.test(href) ? "maplibre" : "3d"); document.head.appendChild(l);
        });
      }
      var ultimoMaplibre = null;
      caricamento = new Promise(function (ok, ko) {
        ["3d/maplibre-gl.js", "3d/vista-3d.js"].forEach(function (src, i) {
          if (i === 0 && window.maplibregl) return;
          if (i === 1 && window.Vista3D) {
            // modulo gia' presente: si aspetta solo MapLibre (se e' stato riaggiunto ora)
            if (window.maplibregl) ok();
            else if (ultimoMaplibre) ultimoMaplibre.onload = function () { if (window.maplibregl) ok(); else ko(); };
            return;
          }
          var s = document.createElement("script");
          s.src = conVersione(src, /maplibre/.test(src) ? "maplibre" : "3d"); s.async = false;
          s.onerror = function () { s.remove(); ko(); };
          if (i === 0) ultimoMaplibre = s;
          if (i === 1) s.onload = function () { if (window.Vista3D && window.maplibregl) ok(); else ko(); };
          document.head.appendChild(s);
        });
      });
      caricamento.catch(function () { caricamento = null; });
      return caricamento;
    }

    function fallisci(msg, definitivo) {
      if (tourAttivo() && tour3D) chiudiTour();
      // la 2D prende la scelta della 3D (un link #3d/<area> resta su quell'area), come col tasto 2D
      chiudi3d(true);
      // la 3D si e' interrotta dopo il via: l'intro non resta appesa ad aspettare la citta'
      if (ponte && ponte.stato === "partita") compostaIntro();
      ponteNo();
      hash2D();
      if (definitivo) gruppoEl.hidden = true;
      // a partita in corso la 2D torna sul muro di adesso (la camera chiesta era della 3D)
      if (caccia3D.d && !cmScheda.hidden) cmInquadra();
      avviso(msg);
    }

    // daTasto: aperta dal tasto 3D (nuova voce di cronologia); altrimenti da un link o
    // da avanti/indietro, e la voce c'e' gia'.
    // silenzioso: l'avvio di default in 3D; senza WebGL vero si resta in 2D senza avviso.
    // ingresso: l'avvio sotto l'intro (vedi in fondo e opt.ingresso di Vista3D.apri).
    function apri3d(sel, daTasto, silenzioso, ingresso) {
      if (aperta) {
        if (sel && sel.tipo === "via") apriViaDaLink(sel.nome);
        else if (sel && sel.tipo === "15") entra15(sel);
        else if (sel && sel.tipo === "ciclabili") entraCicl(sel);
        else if (sel && sel.tipo === "trasporti") entraTrasp(sel);
        else if (sel && sel.tipo === "acqua") entraAcqua(sel);
        else if (sel && sel.tipo === "caldo") entraCaldo(sel);
        else if (sel && window.Vista3D) vola3d(sel);
        return;
      }
      if (presentazioneOn) return;
      // #3d/via=<nome>: si apre quando c'e' lo stradario, dritta sull'area della via
      if (sel && sel.tipo === "via") {
        var nome = sel.nome;
        caricaVie().then(function () {
          var v = viaDiNome(nome), rif = v && areaDiRiferimento(v);
          if (rif) { caricaViaAttiva(v); apri3d({ tipo: "area", codice: rif.feature.properties.codice }, daTasto); return; }
          avviso("La via del link non si è trovata.");
          apri3d({ tipo: "roma" }, daTasto);
        });
        return;
      }
      if (!webglProvato) {
        webglProvato = true;
        if (!webglDisponibile()) {
          base2D(true);
          gruppoEl.hidden = true;
          if (selDaHash()) hash2D();
          if (!silenzioso) avviso("La vista 3D non è disponibile su questo dispositivo.");
          return;
        }
      }
      if (tourAttivo() && !tour3D) chiudiTour();   // la guida della 3D apre la 3D lei stessa
      chiudiSchedaServizio();
      // I 15 minuti accesi in 2D, la lente 15 minuti o un link #3d/15: la 3D si apre nella sua
      // lente 15 minuti (entra15), sullo stesso punto. Il calcolo resta quello della 2D, acceso.
      var da15 = sel && sel.tipo === "15" ? sel : null;
      if (da15) sel = null;
      // Lo stesso per la lente Ciclabili (o un link #3d/ciclabili): la 3D si apre nella sua lente
      // Ciclabili (entraCicl), con la scheda accesa della 2D o quella del link.
      var daCicl = sel && sel.tipo === "ciclabili" ? sel : null;
      if (daCicl) sel = null;
      // E per la lente Trasporti (o un link #3d/trasporti): entraTrasp, con la scheda della 2D o del link.
      var daTrasp = sel && sel.tipo === "trasporti" ? sel : null;
      if (daTrasp) sel = null;
      // E per la lente Acqua (o un link #3d/acqua): entraAcqua, con la scheda della 2D o del link.
      var daAcqua = sel && sel.tipo === "acqua" ? sel : null;
      if (daAcqua) sel = null;
      // E per la lente Caldo (o un link #3d/caldo): entraCaldo, con la vista e la scheda della 2D o del link.
      var daCaldo = sel && sel.tipo === "caldo" ? sel : null;
      if (daCaldo) sel = null;
      // La 3D parte da cio' che la 2D guardava: la sua camera nasce piatta sullo stesso
      // riquadro e da li' si inclina verso la selezione (prima partiva da Roma intera e
      // volava). Dalla lente Ciclabili della 2D la lente 3D inquadra lo stesso riquadro.
      var vista2D = null;
      if (!ingresso) { try { var lb = map.getBounds(); vista2D = [lb.getWest(), lb.getSouth(), lb.getEast(), lb.getNorth()]; } catch (x) {} }
      var vistaCicl2D = !daCicl && lente === "ciclabili" ? vista2D : null;
      var vistaTrasp2D = !daTrasp && lente === "trasporti" ? vista2D : null;
      var vistaAcqua2D = !daAcqua && lente === "acqua" ? vista2D : null;
      var vistaCaldo2D = !daCaldo && lente === "caldo" ? vista2D : null;
      lente3d = VERSIONI.rete && !ingresso && (da15 || (q15 && q15.attivo) || lente === "15") ? "15" :
        (VERSIONI.biciplan && !ingresso && (daCicl || lente === "ciclabili") ? "ciclabili" :
        (VERSIONI.tpl && !ingresso && (daTrasp || lente === "trasporti") ? "trasporti" :
        (VERSIONI.acqua && !ingresso && (daAcqua || lente === "acqua") ? "acqua" :
        (VERSIONI.caldo && !ingresso && (daCaldo || lente === "caldo") ? "caldo" : "quartieri"))));
      aperta = true; segna(true);
      // il municipio che la 2D mostra davvero: il menu segue la 3D, la 2D no (applicaA2D)
      muni2D = activeMunicipio || "";
      var in2d = selezione2D();
      sel = sel || in2d;
      // un hash #3d/<...> che non porta a nulla si legge come Roma, e l'URL si corregge
      if ((sel.tipo === "area" && !entryDi(sel.codice)) || (sel.tipo === "municipio" && !(sel.arabo >= 1 && sel.arabo <= 15))) sel = { tipo: "roma" };
      // l'area d'arrivo si lascia verso il municipio del menu della 2D se e' il suo, se no Roma
      var eSel = sel.tipo === "area" ? entryDi(sel.codice) : null;
      origine = sel.tipo !== "area" ? sel : (eSel && muni2D && muni2D === String(eSel.feature.properties.municipio_num_arabo) ?
        { tipo: "municipio", arabo: parseInt(muni2D, 10) } : { tipo: "roma" });
      // Aperta da un link #3d/<...> la 2D e' altrove: al ritorno deve raggiungere la 3D.
      pendente = JSON.stringify(sel) === JSON.stringify(in2d) ? null : sel;
      hashIngresso = daTasto ? location.pathname + location.search + location.hash : null;
      scriviHash(sel, !!daTasto);
      if (!contenitore) {
        contenitore = document.createElement("div");
        contenitore.id = "vista-3d";
        document.getElementById("map-wrap").appendChild(contenitore);
      }
      contenitore.hidden = false;
      // l'avviso resta anche dopo, finche' la mappa non ha il primo disegno (aggancio.css)
      if (silenzioso) contenitore.removeAttribute("data-attesa"); else contenitore.setAttribute("data-attesa", "");
      contenitore.innerHTML = '<div class="v3d-attesa">Preparo la vista 3D…</div>';
      document.body.classList.add("vista-3d-on");
      // la scheda della 2D sta sopra la 3D solo nell'area: subito quella dell'area di arrivo
      // (nella lente 15 minuti niente scheda: l'area resta per il ritorno a Quartieri)
      var eArrivo = sel.tipo === "area" && lente3d === "quartieri" ? entryDi(sel.codice) : null;
      schedaArea(eArrivo ? eArrivo.feature.properties : null);
      // cartiglio e indietro della barra: il livello di arrivo (o Roma, se si arriva in un'area)
      cartiglioSel = { tipo: "roma" }; cornice3d(sel.tipo === "area" ? { tipo: "roma" } : sel);
      if (mqTelefono.matches) resetBtn.classList.toggle("visible", sel.tipo !== "roma");
      var giro = ++giroApertura;
      carica().then(function () {
        if (!aperta || giro !== giroApertura) return;
        contenitore.innerHTML = "";
        var ok = window.Vista3D.apri({
          contenitore: contenitore,
          aree: QUARTIERI, municipi: MUNICIPI, contorno: ROMA_CONTORNO, vista2D: vista2D,
          palette: PALETTE, amaranto: AMARANTO,
          romani: municipioRomano, tipi: TIPO_SINGOLARE,
          categorie: SERVIZI_CATEGORIE, gruppi: SERVIZI_GRUPPI, attive: serviziAttive, icone: ICONE_SVG, grappolo: htmlGrappolo,
          servizi: function () { return caricaServizi().then(function (r) { return r ? serviziDati : null; }); },
          // scheda del servizio (componente della 2D, sopra la 3D); "15 minuti da qui" resta in
          // 3D: la lente 15 minuti parte (o si sposta) dal servizio
          schedaServizio: function (props, ll, el) {
            apriSchedaServizio(props, ll, el, { quindici: function (p) {
              if (VERSIONI.rete && p) entra15({ punto: L.latLng(p.lat, p.lng) });
            } });
          },
          chiudiScheda: chiudiSchedaServizio,
          tipiAttivi: activeTipi,
          selezione: sel,
          via: viaPer3D(),
          ciclabili: ciclabiliPer3D(),
          ingresso: ingresso,
          riduciMovimento: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          mobile: suMobile(),
          // telefono: la card della guida in alto (la camera inquadra sotto)
          alto: spazioGuida3D,
          // ogni scelta fatta in 3D e' un gesto (tocco, etichetta, vista d'insieme): le
          // statistiche contano municipio e area da qui, come i gestori della 2D
          onSeleziona: function (s) {
            if (s.tipo === "municipio") tracciaMunicipio(s.arabo);
            else if (s.tipo === "area") tracciaArea(entryDi(s.codice));
            viaSegue(s); pendente = s; scriviHash(s); segnaOrigine(s); elencoSegue(s); cornice3d(s);
          },
          // nell'area la scheda della 2D (mostraInfo) sopra la 3D; fuori dall'area via
          onArea: schedaArea,
          // desktop: le cifre del municipio nel cartiglio della 3D (riempiCifreMunicipio della 2D)
          cifre: riempiCifreMunicipio,
          scheda: function () { return infoPanel.classList.contains("visible") ? infoPanel : null; },
          // telefono: il cartiglio della 2D in basso, sopra la 3D (spazio che occupa dal fondo)
          cartiglio: function () {
            var c = document.getElementById("cartiglio");
            return c && c.offsetHeight ? Math.round(document.getElementById("map-wrap").getBoundingClientRect().bottom - c.getBoundingClientRect().top + 12) : 0;
          },
          // nell'area su desktop il pannello Servizi in alto a destra: la camera lo evita,
          // anche se i dati arrivano dopo il volo (il pannello esce comunque, pieno o col
          // messaggio "non disponibili")
          pannello: function () { return areaServizi && !mqTelefono.matches ? destraServizi() : 0; },
          pannelloFondo: function () {
            if (!areaServizi || mqTelefono.matches || !serviziPanelEl || serviziPanelEl.hidden) return 0;
            var w = document.getElementById("map-wrap").getBoundingClientRect(), r = serviziPanelEl.getBoundingClientRect();
            return r.height ? Math.max(0, Math.round(r.bottom - w.top)) : 0;
          },
          // la camera dell'area chiede spazio: il pannello Servizi si riduce alla testata (e si
          // riapre da solo alla camera successiva o al ritorno in 2D, se lo aveva chiuso lei)
          compattaPannello: function (si) {
            if (!serviziPanelEl) return false;
            if (si) {
              if (serviziPanelEl.hidden || serviziPanelEl.classList.contains("collapsed")) return false;
              serviziPanelEl.classList.add("collapsed"); compattoDa3D = true;
              serviziPanelHead.setAttribute("aria-expanded", "false");
              posizionaServiziPanel();
              return true;
            }
            if (!compattoDa3D) return false;
            compattoDa3D = false;
            serviziPanelEl.classList.remove("collapsed");
            serviziPanelHead.setAttribute("aria-expanded", "true");
            posizionaServiziPanel();
            return false;
          },
          onErrore: function (msg, definitivo) { aperta = true; fallisci(msg, definitivo !== false); }
        });
        if (ok === false && aperta) { fallisci("La vista 3D non è disponibile su questo dispositivo.", true); return; }
        // la lente 15 minuti: la 3D la applica appena la mappa e' pronta
        if (aperta && lente3d === "15") { lente3d = "quartieri"; entra15(da15 || {}); }
        // la lente Ciclabili: allo stesso modo
        else if (aperta && lente3d === "ciclabili") { lente3d = "quartieri"; entraCicl(daCicl || { vista2D: vistaCicl2D }); }
        // e la lente Trasporti
        else if (aperta && lente3d === "trasporti") { lente3d = "quartieri"; entraTrasp(daTrasp || { vista2D: vistaTrasp2D }); }
        // e la lente Acqua
        else if (aperta && lente3d === "acqua") { lente3d = "quartieri"; entraAcqua(daAcqua || { vista2D: vistaAcqua2D }); }
        // e la lente Caldo
        else if (aperta && lente3d === "caldo") { lente3d = "quartieri"; entraCaldo(daCaldo || { vista2D: vistaCaldo2D }); }
        // una Caccia ai muri in corso: la 3D la riceve intera (e con lei passa alla 3D piatta)
        if (aperta && caccia3D.d) mandaCaccia();
        // statistiche: il tasto 3D conta solo qui, a 3D aperta davvero (non senza WebGL, non
        // nella presentazione, non se il caricamento fallisce); la guida e' esclusa da traccia
        if (daTasto && aperta) traccia("vista", { modo: "3D" });
        if (aperta) riscaldaInSottofondo(giro);
      }).catch(function () { if (aperta && giro === giroApertura) fallisci("La vista 3D non si è caricata: riprova più tardi.", false); });
    }

    function entryDi(codice) {
      return entries.filter(function (x) { return String(x.feature.properties.codice) === String(codice); })[0] || null;
    }
    function applicaA2D(s) {
      if (s.tipo === "area") {
        var e = entryDi(s.codice);
        if (!e) { pulisciHash(); return; }
        if (activeMunicipio && activeMunicipio !== String(e.feature.properties.municipio_num_arabo)) {
          activeMunicipio = ""; municipioSelect.value = ""; applicaFiltri(); aggiornaRollup();
        }
        // con la via aperta in 3D si torna sulla via intera, come la ricerca della 2D
        if (inVia(s) && viaAttiva.traccia) { selezionaEntry(e, false, true); inquadraVia(viaAttiva.traccia); }
        else selezionaEntry(e, false);
        return;
      }
      if (selectedLayer) deseleziona();
      // senza area nella 2D resta accesa la voce che la 3D ha evidenziato: via anche quella
      var att = document.querySelector("#area-list li.active");
      if (att) att.classList.remove("active");
      var valore = s.tipo === "municipio" ? String(s.arabo) : "";
      // il menu ha gia' seguito la 3D: conta il municipio che la 2D mostrava all'apertura
      if (municipioSelect.value !== valore || muni2D !== valore) {
        municipioSelect.value = valore; municipioSelect.dispatchEvent(new Event("change"));
      } else if (!valore) { rimuoviIngresso(); vistaInsieme(); }
      pulisciHash();
    }

    // applica=false: la 2D ha gia' qualcosa da fare (via cercata, presentazione, hash).
    // Dalla lente 15 minuti i 15 minuti restano accesi: la 2D li ha gia' (punto, strade e
    // servizi li disegna lei, la 3D li riceve) e si ritrova sul calcolo, con #15=.
    function chiudi3d(applica) {
      if (!aperta) return;
      var era15 = lente3d === "15", eraCicl = lente3d === "ciclabili", eraTrasp = lente3d === "trasporti", eraAcqua = lente3d === "acqua", eraCaldo = lente3d === "caldo";
      // dalla lente Ciclabili (Trasporti, Acqua, Caldo) la 2D resta nella lente, sul punto che la 3D guardava
      var vistaCicl = eraCicl || eraTrasp || eraAcqua || eraCaldo ? vistaDella3D() : null;
      // da Quartieri la 2D riparte dal punto che la 3D guardava, senza animazione: prima
      // ripartiva da dove l'aveva lasciata (spesso Roma intera) e volava per 1,2 s fino alla
      // selezione. I 15 minuti hanno il loro inquadramento (q15Inquadra).
      var vistaQ = !era15 && !eraCicl && !eraTrasp && !eraAcqua && !eraCaldo ? vistaDella3D() : null;
      // i mezzi e il riquadro del mezzo tornano alla Leaflet (prima che la 3D si svuoti)
      if (eraTrasp) lasciaTrasp();
      lente3d = "quartieri";
      aperta = false; segna(false);
      area3d = false; avvisoPiste();
      chiudiSchedaServizio();
      try { if (window.Vista3D) window.Vista3D.chiudi(); } catch (e) {}
      if (contenitore) { contenitore.hidden = true; contenitore.innerHTML = ""; contenitore.style.background = ""; }
      document.body.classList.remove("vista-3d-on");
      map.invalidateSize();
      if (vistaQ) { try { map.setView(vistaQ.centro, vistaQ.zoom, { animate: false }); } catch (x) {} }
      servizi2D();
      aggiornaServizi2D();
      // nella lente la selezione della 3D non e' cambiata, e applicata coi 15 minuti accesi
      // sposterebbe il punto (selezionaEntry): la 2D tiene la sua
      var s = era15 || eraCicl || eraTrasp || eraAcqua || eraCaldo ? null : pendente; pendente = null;
      // senza una scelta da applicare (Indietro, ricerca, guida) l'elenco torna quello
      // della 2D; con una scelta resta quello della 3D e applicaA2D ci porta la 2D
      if (!(applica && s)) elenco2D();
      if (applica) {
        if (s) applicaA2D(s);
        else if (!era15 && !eraCicl && !eraTrasp && !eraAcqua && !eraCaldo) hash2D();
      }
      // una via aperta in 3D resta solo se la 2D e' su un'area che la via attraversa
      if (viaAttiva && !(selectedEntry && inVia({ tipo: "area", codice: selectedEntry.feature.properties.codice }))) pulisciVia();
      // la scheda torna quella della 2D: posizione e stile della 2D, aperta solo se la 2D
      // ha un'area scelta
      infoPanel.style.transform = ""; infoPanel.style.transition = "";
      cartiglioSel = null; aggiornaCartiglio(); aggiornaReset();
      if (selectedEntry) mostraInfo(selectedEntry.feature.properties);
      else if (infoPanel.classList.contains("visible")) {
        infoPanel.classList.remove("visible");
        if (serviziPanelEl) posizionaServiziPanel();
      }
      if (era15 && q15.attivo) {
        q15Inquadra(false);
        var p = q15.marker ? q15.marker.getLatLng() : null;
        if (history.replaceState) history.replaceState(null, "", p ? "#15=" + p.lat.toFixed(4) + "," + p.lng.toFixed(4) + (q15.modo === "bici" ? ",bici" : "") :
          (hashLente() || location.pathname + location.search));
      }
      if (eraCicl && lente === "ciclabili") {
        if (vistaCicl) { try { map.setView(vistaCicl.centro, vistaCicl.zoom, { animate: false }); } catch (x) {} }
        // l'hash della lente solo nel ritorno voluto (tasto 2D, Esc, indietro): con una
        // navigazione (presentazione, hash scritto a mano) l'hash e' gia' quello giusto
        if (applica && history.replaceState) history.replaceState(null, "", hashCicl());
      }
      // dalla lente Trasporti la 2D resta nella lente con la stessa scheda, sul punto che la 3D
      // guardava; il canvas dei mezzi torna sulla Leaflet (vvAggiorna)
      if (eraTrasp && lente === "trasporti") {
        if (vistaCicl) { try { map.setView(vistaCicl.centro, vistaCicl.zoom, { animate: false }); } catch (x) {} }
        vvAggiorna();
        if (applica && history.replaceState) history.replaceState(null, "", tpHash());
      }
      // dalla lente Acqua lo stesso: la 2D resta nella lente con la stessa scheda
      if (eraAcqua && lente === "acqua") {
        if (vistaCicl) { try { map.setView(vistaCicl.centro, vistaCicl.zoom, { animate: false }); } catch (x) {} }
        if (applica && history.replaceState) history.replaceState(null, "", aqHash());
      }
      // dalla lente Caldo lo stesso, con la stessa vista e la stessa area
      if (eraCaldo && lente === "caldo") {
        if (vistaCicl) { try { map.setView(vistaCicl.centro, vistaCicl.zoom, { animate: false }); } catch (x) {} }
        if (applica && history.replaceState) history.replaceState(null, "", cvHash());
      }
      if (dopoChiusura) { var f = dopoChiusura; dopoChiusura = null; f(); }
    }
    var dopoChiusura = null;

    // Ritorno in 2D dal tasto, da Esc o dalla guida: se la voce di cronologia e' quella
    // aggiunta entrando, si torna indietro di una (la chiusura arriva con hashchange).
    function torna2D() {
      if (!aperta) return;
      if (voceNostra()) {
        ritornoApplica = true;
        history.back();
        setTimeout(function () { if (aperta && ritornoApplica) { ritornoApplica = false; chiudi3d(true); } }, 600);
      } else chiudi3d(true);
    }

    // Con la 3D aperta basta il pannello (coperto, ma pronto e coerente); i marker della
    // Leaflet nascosta si ridisegnano alla chiusura, quando aperta e' gia' false.
    function aggiornaServizi2D() {
      if (serviziStato !== "ok" || !ambitoServiziCorrente) return;
      disegnaServiziPanel();
      if (!aperta) disegnaServizi(false);
    }

    // ---------- Pannello Servizi della 2D sopra la 3D ----------
    // Nell'area il pannello vero della 2D (#servizi-panel), alzato sopra la 3D da
    // body.vista-3d-on, mostra le categorie dell'area della 3D; a Roma e nel municipio e'
    // nascosto. Le caselle cambiano serviziAttive come in 2D e la 3D si ridisegna; i marker
    // della Leaflet coperta no: li rifa' il ritorno in 2D (servizi2D + aggiornaServizi2D).
    // I punti del focus della 2D (serviziFocusCorrenti) restano quelli della 2D: il pannello
    // si disegna coi punti dell'area della 3D scambiandoli per un attimo, cosi' un
    // ridisegno della Leaflet (moveend, zoomend) non ci mette mai i servizi della 3D.
    function serviziArea(props) {
      areaServizi = props ? props.codice : null;
      if (!serviziPanelEl) return;
      if (!props) { serviziPanelEl.hidden = true; return; }
      var codice = areaServizi;
      var riempi = function (ok) {
        if (!aperta || areaServizi !== codice) return;
        if (!ok || serviziStato !== "ok") { mostraServiziNonDisponibili(); return; }
        var punti2D = serviziFocusCorrenti;
        serviziFocusCorrenti = serviziDati.filter(function (p) { return p.props.codice_area === codice; });
        try { disegnaServiziPanel(); } finally { serviziFocusCorrenti = punti2D; }
        serviziPanelEl.hidden = false;
        posizionaServiziPanel();
      };
      // dati gia' pronti: subito, cosi' la camera dell'area (opt.pannello) ne conosce
      // l'ingombro; se no quando arrivano, dopo il ridisegno della 2D a fine caricamento
      if (serviziStato === "ok") riempi(true);
      else Promise.resolve(caricaServizi()).then(riempi);
    }
    // Desktop, area della 3D: il pannello sale in cima alla mappa (sotto la legenda della
    // 2D, coperta, galleggiava a mezza altezza sopra la tessera), a sinistra dei pulsanti
    // dello zoom della 3D, e l'elenco scende fino all'attribuzione. posizionaServiziPanel
    // della 2D lo mette sotto la legenda: si chiama lei (stile, 15 minuti) e poi si corregge.
    // Riassegnata qui: mostraInfo, la scheda e la 3D passano tutte da questo nome (resize e
    // ResizeObserver della legenda tengono l'originale: c'e' il resize qui sotto).
    // margine destro del pannello (a sinistra dello zoom della 3D) e, con larghezza=true,
    // tutto lo spazio che occupa da destra (anche da nascosto: max-width del CSS)
    function destraServizi(larghezza) {
      if (!serviziPanelEl) return 0;
      var wrap = document.getElementById("map-wrap").getBoundingClientRect(), destra = 12;
      var zoom = contenitore && contenitore.querySelector(".maplibregl-ctrl-top-right .maplibregl-ctrl");
      if (zoom && zoom.offsetWidth) destra = Math.round(wrap.right - zoom.getBoundingClientRect().left + 10);
      if (larghezza === false) return destra;
      return destra + (serviziPanelEl.offsetWidth || parseFloat(getComputedStyle(serviziPanelEl).maxWidth) || 210);
    }
    var posizionaServiziPanel2D = posizionaServiziPanel;
    posizionaServiziPanel = function () {
      var spazio = posizionaServiziPanel2D();
      if (!aperta || !areaServizi || !serviziPanelEl || mqTelefono.matches || !contenitore) return spazio;
      var wrap = document.getElementById("map-wrap").getBoundingClientRect();
      // sotto la legenda delle piste ciclabili, se c'e' (aggancio.css), come nella 2D
      var lg = legendEl.classList.contains("con-ciclabili") ? legendEl.getBoundingClientRect() : null;
      var cima = lg && lg.height ? Math.round(lg.bottom - wrap.top + 10) : 12;
      serviziPanelEl.style.top = cima + "px";
      serviziPanelEl.style.right = destraServizi(false) + "px";
      var fondo = wrap.bottom - 12, attr = contenitore.querySelector(".maplibregl-ctrl-bottom-right .maplibregl-ctrl");
      if (attr && attr.offsetHeight) fondo = Math.min(fondo, attr.getBoundingClientRect().top - 8);
      // finestra stretta: la scheda dell'area puo' stare sotto il pannello (le colonne si toccano)
      var sch = infoPanel.classList.contains("visible") ? infoPanel.getBoundingClientRect() : null;
      if (sch && sch.width) {
        var pr = serviziPanelEl.getBoundingClientRect();
        if (sch.right > pr.left && sch.left < pr.right && sch.top > pr.top) fondo = Math.min(fondo, sch.top - 10);
      }
      var testa = serviziPanelHead.getBoundingClientRect().height || 36;
      spazio = Math.round(fondo - (wrap.top + cima) - testa - 13);
      serviziPanelBody.style.maxHeight = Math.max(SERVIZI_CORPO_MIN, spazio) + "px";
      return spazio;
    };
    window.addEventListener("resize", function () { if (aperta && areaServizi) posizionaServiziPanel(); });
    // la scheda cambia altezza quando arrivano i servizi: il pannello ricalcola il suo fondo
    if (window.ResizeObserver) new ResizeObserver(function () { if (aperta && areaServizi) posizionaServiziPanel(); }).observe(document.getElementById("info-panel"));
    // Al ritorno: il pannello torna all'ambito della 2D (marker ridisegnati dal chiamante).
    function servizi2D() {
      areaServizi = null;
      if (compattoDa3D && serviziPanelEl) {
        compattoDa3D = false; serviziPanelEl.classList.remove("collapsed");
        if (serviziPanelHead) serviziPanelHead.setAttribute("aria-expanded", "true");
      }
      if (!serviziPanelEl || (q15 && q15.attivo)) return;
      serviziPanelEl.hidden = !ambitoServiziCorrente || serviziStato !== "ok";
      posizionaServiziPanel();
    }
    // Caselle cambiate a 3D aperta: lo stesso stato del gestore della 2D (serviziAttive,
    // casella del gruppo), poi la 3D. In cattura e fermato qui: il gestore della 2D
    // ridisegnerebbe anche i marker della Leaflet coperta.
    // ATTENZIONE: copia i gestori change di disegnaServiziPanel nel template (casella del
    // gruppo e casella della categoria): se cambiano li', questa va riallineata.
    if (serviziPanelHead) serviziPanelHead.addEventListener("click", function () { compattoDa3D = false; });
    var serviziPanelBodyEl = document.getElementById("servizi-panel-body");
    if (serviziPanelBodyEl) serviziPanelBodyEl.addEventListener("change", function (ev) {
      if (!aperta) return;
      var t = ev.target, det = t && t.closest ? t.closest(".sp-gruppo") : null;
      if (!det || t.type !== "checkbox") return;
      ev.stopPropagation();
      var gruppo = det.querySelector(".sp-chk-gruppo");
      var caselle = [].slice.call(det.querySelectorAll('input[id^="sp-chk-"]'));
      var categorie = caselle.map(function (c) { return { chiave: c.id.slice(7) }; });
      if (t === gruppo) caselle.forEach(function (c) { c.checked = t.checked; });
      caselle.forEach(function (c) { serviziAttive[c.id.slice(7)] = c.checked; });
      statoCasellaGruppo(gruppo, categorie);
      if (window.Vista3D && window.Vista3D.attiveCambiate) window.Vista3D.attiveCambiate();
    }, true);

    // ---------- Elenco che segue la 3D ----------
    // Le scelte fatte dentro la 3D arrivano all'elenco come dalla 2D: menu municipio,
    // filtro, riepilogo, voce evidenziata. La mappa Leaflet non si muove, e la sua area
    // scelta non viene deselezionata dal filtro (toglierebbe la scheda e il pannello
    // sopra la 3D): al ritorno ci pensa applicaA2D.
    // Il filtro senza la deselezione della 2D (applicaFiltri chiude l'area scelta se il
    // filtro la nasconde): l'elenco e le sagome della Leaflet possono restare
    // incoerenti con l'area della 2D solo finche' la 3D e' aperta: alla chiusura le
    // riallinea elenco2D() (senza applicare) o applicaA2D (con una scelta da applicare).
    function filtraSenzaDeselezionare() {
      var sel = selectedEntry;
      selectedEntry = null;
      try { applicaFiltri(); } finally { selectedEntry = sel; }
    }
    function filtraElenco(valore) {
      municipioSelect.value = valore;
      if (activeMunicipio === valore) return;
      activeMunicipio = valore;
      filtraSenzaDeselezionare();
      aggiornaRollup();
    }
    // Chiusura senza applicare: l'elenco torna allo stato della 2D (menu, filtro vero,
    // riepilogo, voce dell'area scelta), coerente con la scheda e le sagome della Leaflet.
    function elenco2D() {
      municipioSelect.value = muni2D;
      activeMunicipio = muni2D;
      applicaFiltri();
      aggiornaRollup();
      var att = document.querySelector("#area-list li.active");
      if (att) att.classList.remove("active");
      if (selectedEntry) evidenziaLista(selectedEntry);
    }
    // La ricerca scritta a 3D aperta filtra l'elenco come in 2D, ma senza deselezionare
    // l'area della 2D (toglierebbe la scheda sopra la 3D): copia il gestore input di searchEl
    // nel template (testoRicerca, applicaFiltri, aggiornaVie, e su telefono l'elenco sotto la
    // barra, cercaApri), da riallineare se cambia.
    searchEl.addEventListener("input", function (ev) {
      if (!aperta) return;
      ev.stopImmediatePropagation();
      testoRicerca = foldAccenti(searchEl.value.trim());
      if (vieStato === "errore" && testoRicerca.length >= 3) caricaVie();
      filtraSenzaDeselezionare();
      aggiornaVie();
      cercaApri(true);
    }, true);
    function elencoSegue(s) {
      if (s.tipo === "area") {
        var e = entryDi(s.codice);
        if (!e) return;
        filtraElenco(String(e.feature.properties.municipio_num_arabo));
        evidenziaLista(e);
        return;
      }
      filtraElenco(s.tipo === "municipio" ? String(s.arabo) : "");
      var att = document.querySelector("#area-list li.active");
      if (att) att.classList.remove("active");
    }

    function segnaOrigine(s) { if (s.tipo !== "area") origine = s; }
    // Nella lente 15 minuti un'area scelta (elenco, ricerca) sposta il punto, come la 2D coi
    // 15 minuti accesi; municipio e Roma tornano a Quartieri e ci volano.
    function vola3d(s) {
      if (in15()) {
        var e15 = s.tipo === "area" ? entryDi(s.codice) : null, c15 = e15 && centro15Di(e15);
        if (c15) { q15Piazza(c15, true); return; }
        esci15();
      }
      // le lenti Ciclabili, Trasporti, Acqua e Caldo non hanno schede d'area: un'area (o un municipio) scelta
      // torna a Quartieri, come la 2D
      esciCicl(); esciTrasp(); esciAcqua(); esciCaldo();
      viaSegue(s);
      pendente = s; scriviHash(s); segnaOrigine(s); cornice3d(s);
      if (window.Vista3D) window.Vista3D.seleziona(s);
    }

    // ---------- Via cercata con la 3D aperta ----------
    // La via e' quella della 2D (viaAttiva): la scheda sopra la 3D ne mostra il blocco "via"
    // (aggiornaBloccoVia) e la Leaflet coperta ne ha il tracciato, pronto per il ritorno in 2D.
    // La 3D vola sull'area di riferimento e dipinge il tracciato sul tetto della tessera
    // (Vista3D.via). Un'area che la via attraversa la tiene (chip della scheda, tocco sulla
    // 3D); ogni altra scelta, la x, Esc e "Vista d'insieme" la tolgono, come nella 2D.
    function inVia(s) { return !!(viaAttiva && s && s.tipo === "area" && viaAttiva.via.aree.indexOf(s.codice) !== -1); }
    function viaSegue(s) { if (viaAttiva && !inVia(s)) pulisciVia(); }
    function viaDiNome(nome) { return VIE ? VIE.filter(function (v) { return v.nome === nome; })[0] || null : null; }
    function viaPer3D() { return viaAttiva && viaAttiva.linee ? { nome: viaAttiva.via.nome, linee: viaAttiva.linee } : null; }
    // la via diventa quella attiva (tolta dal tetto quella di prima) e il tracciato si carica
    function caricaViaAttiva(v) {
      var gen = {};
      viaAttiva = { via: v, gen: gen };
      viaLayer.clearLayers();
      if (aperta && window.Vista3D && window.Vista3D.via) window.Vista3D.via(null);
      lineeVia(v).then(function (linee) {
        if (viaAttiva && viaAttiva.gen === gen && linee.length) tracciaVia(linee);
      }).catch(function () {});
    }
    function mostraVia3d(v) {
      var rif = areaDiRiferimento(v);
      if (!rif) return;
      caricaViaAttiva(v);
      var s = { tipo: "area", codice: rif.feature.properties.codice };
      vola3d(s); elencoSegue(s);
      if (suMobile()) chiudiDrawer();
    }
    function apriViaDaLink(nome) {
      caricaVie().then(function () {
        var v = viaDiNome(nome);
        if (v && aperta) mostraVia3d(v);
        else if (!v) avviso("La via del link non si è trovata.");
      });
    }
    // Riassegnate: la ricerca (risultati della barra laterale e della barra del telefono,
    // Invio nel campo) e i chip del blocco "via" le chiamano per nome.
    var mostraVia2D = mostraVia;
    mostraVia = function (v) {
      if (in15() && !presentazioneOn) via15(v);
      else if (aperta && !presentazioneOn) { esciCicl(); esciTrasp(); esciAcqua(); esciCaldo(); mostraVia3d(v); }
      else mostraVia2D(v);
    };
    var selezionaEntry2D = selezionaEntry;
    selezionaEntry = function (entry, daLista) {
      if (!aperta || presentazioneOn) return selezionaEntry2D.apply(this, arguments);
      // nella lente Caldo l'area scelta da elenco o ricerca apre la sua scheda, come in 2D
      if (inCaldo() && cv.pronto && daLista) return selezionaEntry2D.apply(this, arguments);
      var s = { tipo: "area", codice: entry.feature.properties.codice };
      vola3d(s); elencoSegue(s);
      if (daLista && suMobile()) chiudiDrawer();
    };
    // il tracciato arrivato (anche da una ricerca della 2D poco prima del tasto 3D) va sul tetto
    var tracciaVia2D = tracciaVia;
    tracciaVia = function (linee) {
      var t = tracciaVia2D(linee);
      viaAttiva.linee = linee;
      if (aperta && window.Vista3D && window.Vista3D.via) window.Vista3D.via(viaPer3D());
      return t;
    };
    var pulisciVia2D = pulisciVia;
    pulisciVia = function () {
      pulisciVia2D();
      if (aperta && window.Vista3D && window.Vista3D.via) window.Vista3D.via(null);
    };

    // ---------- Deseleziona della 2D con la 3D aperta ----------
    // Esc della 2D (anche dalla ricerca vuota o dopo "Cos'e'"), i filtri per tipo e ogni
    // altro percorso della 2D che deseleziona toglierebbero la scheda (e il pannello Servizi)
    // mentre la 3D resta nell'area. Con la 3D aperta la 2D non deseleziona: la sua area resta
    // scelta e al ritorno la riallineano applicaA2D o elenco2D (che rifa' applicaFiltri a 3D
    // chiusa). La presentazione chiude la 3D e deve poter ripulire la 2D: li' passa.
    // Riassegnata: chi chiama deseleziona per nome (applicaFiltri, Esc, ...) passa di qui.
    var deseleziona2D = deseleziona;
    deseleziona = function () {
      if (aperta && !presentazioneOn) return;
      deseleziona2D.apply(this, arguments);
    };

    // ---------- Scheda della 2D sopra la 3D ----------
    // Nell'area la scheda e' quella vera della 2D (#info-panel, riempita da mostraInfo), alzata
    // sopra la 3D da body.vista-3d-on. Su telefono e' la scheda bassa della 2D (maniglia,
    // tocco e trascinamento sono della 2D); la x e il trascinamento che lascia l'area non
    // arrivano a deseleziona della 2D: qui diventano una selezione della 3D.
    var infoPanel = document.getElementById("info-panel");
    function schedaArea(props) {
      area3d = !!props; avvisoPiste();
      serviziArea(props);
      if (!props) {
        infoPanel.classList.remove("visible");
        infoPanel.style.transform = ""; infoPanel.style.transition = "";
        if (serviziPanelEl) posizionaServiziPanel();
        return;
      }
      // ogni ingresso in un'area parte con la scheda bassa (la camera inquadra sopra di lei)
      infoPanel.scrollTop = 0;
      mostraInfo(props);
      schedaAlta(false);
    }
    // ---------- Piste ciclabili con la 3D aperta ----------
    // Uno stato solo, quello della 2D (cicl.acceso): la casella in legenda (o nel foglio
    // Livelli) lo cambia anche a 3D aperta, e la 3D lo riceve all'apertura (opt.ciclabili)
    // e a ogni cambio (Vista3D.ciclabili). Il passaggio fra 2D e 3D non lo tocca. In 3D le
    // piste stanno solo sul tetto della tessera d'area: senza area aperta, accese, l'avviso.
    var area3d = false;
    // nella lente 15 minuti le piste stanno a terra: niente avviso
    function avvisoPiste() { ciclSenzaTetto = aperta && !area3d && lente3d === "quartieri"; ciclabiliAvviso(); }
    ciclabiliA3D = function () {
      if (aperta && window.Vista3D && window.Vista3D.ciclabili) window.Vista3D.ciclabili(ciclabiliPer3D());
    };

    // deseleziona della 2D tradotto in 3D: la x (e ogni altro percorso che lascia l'area)
    // porta sempre al municipio dell'area, da qualsiasi ingresso; li' "Vista d'insieme" resta
    // e porta a Roma. L'elenco si riallinea al municipio.
    // indietro (tasto indietro della barra): si sale al livello da cui si e' entrati
    // nell'area, Roma intera se si veniva da Roma.
    function deseleziona3d(indietro) {
      var s = window.Vista3D && window.Vista3D.selezione();
      var e = s && s.tipo === "area" ? entryDi(s.codice) : null;
      var dest = e && !(indietro && origine.tipo === "roma") ?
        { tipo: "municipio", arabo: parseInt(e.feature.properties.municipio_num_arabo, 10) } : { tipo: "roma" };
      pulisciVia();
      schedaArea(null);
      vola3d(dest);
      elencoSegue(dest);
    }
    var lasciaArea2D = lasciaArea;
    lasciaArea = function () { if (aperta && !presentazioneOn) deseleziona3d(); else lasciaArea2D(); };
    function dentroScheda(ev) { return aperta && ev.target && ev.target.closest && ev.target.closest("#info-panel"); }
    document.addEventListener("click", function (ev) {
      if (!dentroScheda(ev)) return;
      if (ev.target.closest("#info-close")) { ev.stopPropagation(); ev.preventDefault(); deseleziona3d(); }
    }, true);

    // ---------- Cornice del telefono sopra la 3D ----------
    // Il cartiglio della 2D dice il livello della 3D (Roma o il municipio); il tasto indietro
    // della barra sale di un livello nella 3D: dall'area al livello da cui si era entrati,
    // dal municipio a Roma intera.
    function cornice3d(s) {
      cartiglioSel = s && s.tipo !== "area" ? s : cartiglioSel;
      aggiornaCartiglio();
      if (mqTelefono.matches) resetBtn.classList.toggle("visible", !!s && s.tipo !== "roma");
    }
    resetBtn.addEventListener("click", function (ev) {
      if (!aperta) return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      if (in15()) { esci15(true); return; }
      if (inCicl()) { if (bpSch.tipo) bpChiudiScheda(); else esciCicl(); return; }
      if (inTrasp()) { if (!vvBoxEl.hidden) vvBoxChiudi(true); else if (tp.scheda) tpIndietro(); else esciTrasp(); return; }
      if (inAcqua()) { if (aq.scheda) aqChiudiScheda(); else esciAcqua(); return; }
      if (inCaldo()) { if (cv.area) cvChiudiScheda(); else esciCaldo(); return; }
      var s = window.Vista3D && window.Vista3D.selezione();
      if (s && s.tipo === "area") deseleziona3d(true);
      else { var dest = { tipo: "roma" }; vola3d(dest); elencoSegue(dest); }
    }, true);
    // "15 min" della scheda: la lente 15 minuti della 3D, dal centro dell'area aperta (o dalla
    // via aperta), come avvia15DaScheda della 2D.
    document.getElementById("info-q15-btn").addEventListener("click", function (ev) {
      if (!aperta) return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      var s = window.Vista3D && window.Vista3D.selezione(), e = s && s.tipo === "area" ? entryDi(s.codice) : null;
      entra15({ punto: e ? centro15Di(e) : null });
    }, true);
    // Livelli > "A piedi in 15 minuti da un punto" (telefono): la lente, senza punto.
    document.getElementById("livelli-q15").addEventListener("click", function (ev) {
      if (!aperta) return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      chiudiLivelli();
      entra15({});
    }, true);
    // Il tasto posizione sopra la 3D: l'area trovata si apre in 3D.
    var posizioneTrovata2D = posizioneTrovata;
    posizioneTrovata = function (e, ll) {
      if (!aperta) { posizioneTrovata2D(e, ll); return; }
      var s = { tipo: "area", codice: e.feature.properties.codice };
      vola3d(s); elencoSegue(s);
    };

    // statistiche: il tasto usato davvero (non Esc, non la guida, non i link); il 3D si conta
    // in apri3d, quando la 3D si e' aperta
    btn3d.addEventListener("click", function () { apri3d(null, true); });
    btn2d.addEventListener("click", function () { if (aperta) traccia("vista", { modo: "2D" }); torna2D(); });

    // Il ritorno in 2D senza fondo vuoto: le tile OSM escono sotto la 3D (segna, base2D) e
    // tornano prima del clic. scalda2D mette la 2D dove guarda la 3D (come chiudi3d, da
    // Quartieri) e aggiunge la base sotto la 3D; se poi la 3D si sposta di molto non si
    // ritoglie, basta che ci sia.
    function scalda2D() {
      if (!aperta) return;
      var v = lente3d === "quartieri" ? vistaDella3D() : null;
      if (v) { try { map.setView(v.centro, v.zoom, { animate: false }); } catch (x) {} }
      base2D(true);
    }
    // 1. sull'intenzione: dito o puntatore sul tasto 2D, o il fuoco da tastiera (qualche
    // centinaio di ms prima del clic)
    ["pointerenter", "focus", "touchstart"].forEach(function (ev) {
      btn2d.addEventListener(ev, scalda2D, ev === "touchstart" ? { passive: true } : false);
    });
    // 2. in sottofondo, solo su desktop e su una rete buona: a 3D ferma (idle di MapLibre),
    // a intro finita, dopo 4 s e a CPU libera. Sul telefono mai: costa byte a chi non torna.
    function riscaldaInSottofondo(giro) {
      if (mqTelefono.matches) return;
      var c = navigator.connection;
      if (c && (c.saveData || /2g|3g/.test(c.effectiveType || ""))) return;
      var m = window.Vista3D && window.Vista3D.mappa && window.Vista3D.mappa();
      if (!m || !m.once) return;
      m.once("idle", function () {
        window.MAPPA_INTRO.poi(function () {
          setTimeout(function () {
            var ric = window.requestIdleCallback || function (f) { return setTimeout(f, 1); };
            ric(function () { if (aperta && giro === giroApertura) scalda2D(); }, { timeout: 3000 });
          }, 4000);
        });
      });
    }

    // In 3D l'elenco, il filtro municipio e la ricerca (aree e vie, vedi mostraVia e
    // selezionaEntry sopra) fanno volare la 3D; la guida e la presentazione riportano in 2D
    // (lassu' non ci sono).
    var sidebar = document.getElementById("sidebar");
    function areaDaLi(target) {
      var li = target && target.closest ? target.closest("#area-list li") : null;
      return li ? entries.filter(function (x) { return x.li === li; })[0] : null;
    }
    function scegliDaElenco(ev) {
      var e = areaDaLi(ev.target);
      if (!e) return false;
      ev.stopPropagation(); ev.preventDefault();
      tracciaArea(e);
      if (inCaldo() && cv.pronto) { selezionaEntry2D(e, true); return true; }   // la sua scheda, nella lente
      vola3d({ tipo: "area", codice: e.feature.properties.codice });
      evidenziaLista(e);
      if (suMobile()) chiudiDrawer();
      return true;
    }
    sidebar.addEventListener("click", function (ev) {
      if (!aperta) return;
      scegliDaElenco(ev);
    }, true);
    // Invio nel campo e sui risultati per via li gestisce la 2D (che apre con mostraVia e
    // selezionaEntry, o col clic sulla voce dell'elenco)
    sidebar.addEventListener("keydown", function (ev) {
      if (!aperta || (ev.key !== "Enter" && ev.key !== " ")) return;
      if (ev.target === searchEl || (ev.target.closest && ev.target.closest("#street-results"))) return;
      scegliDaElenco(ev);
    }, true);
    sidebar.addEventListener("change", function (ev) {
      if (!aperta || ev.target !== municipioSelect) return;
      ev.stopPropagation();
      var v = municipioSelect.value, dest = v ? { tipo: "municipio", arabo: parseInt(v, 10) } : { tipo: "roma" };
      if (v && ev.isTrusted) tracciaMunicipio(v);   // la legenda conta da se'
      activeMunicipio = null;   // filtraElenco riapplica sempre il filtro
      elencoSegue(dest);        // menu, filtro e nessuna voce evidenziata, come la 2D
      vola3d(dest);
    }, true);
    // Filtri per tipo (Rioni, Quartieri, Zone funzionali): il pulsante della 2D cambia
    // activeTipi e applica i suoi filtri (sul proprio click, prima di questo che arriva in
    // risalita; la sua deselezione e' fermata sopra); la 3D aperta li segue. Se il tipo
    // spento e' quello dell'area della 3D, come la 2D: l'area si lascia (stessa strada della x).
    var tipoButtons = document.getElementById("tipo-buttons");
    if (tipoButtons) tipoButtons.addEventListener("click", function (ev) {
      if (!aperta || !window.Vista3D || !window.Vista3D.filtraTipi) return;
      if (!(ev.target.closest && ev.target.closest(".tipo-btn"))) return;
      window.Vista3D.filtraTipi(activeTipi);
      if (in15() || inCicl() || inTrasp() || inAcqua() || inCaldo()) return;   // nella lente cambiano solo i confini; l'area del ritorno resta
      var s = window.Vista3D.selezione(), e = s && s.tipo === "area" ? entryDi(s.codice) : null;
      if (e && !activeTipi[e.feature.properties.tipo]) deseleziona3d();
    });
    // ---------- Lente 15 minuti in 3D ----------
    // Il selettore delle lenti resta sopra la 3D: "15 minuti" non torna piu' in 2D. La 3D passa
    // alla modalita' piatta (Vista3D.lente) e il calcolo resta quello della 2D, acceso come in
    // 2D (q15Attiva, q15Piazza, pannello #q15-panel sopra la 3D): il tocco sulla 3D e il
    // segnaposto trascinato chiamano q15Piazza, e punto, strade e servizi della 2D arrivano
    // alla 3D da quindiciA3D (Vista3D.quindici). La Leaflet coperta ha lo stesso calcolo:
    // tornando in 2D (chiudi3d) i 15 minuti sono gia' li', sullo stesso punto. "Quartieri", la
    // x del pannello, Esc e l'indietro del telefono tornano alla 3D di prima (esci15).
    function in15() { return aperta && lente3d === "15"; }
    // da: { punto (L.LatLng), modo ("piedi" | "bici", da un link) }, tutto facoltativo
    function entra15(da) {
      da = da || {};
      if (!aperta || !VERSIONI.rete) return;
      var nuova = lente3d !== "15";
      if (nuova) {
        if (lente3d === "trasporti") lasciaTrasp();
        lente3d = "15";
        chiudiSchedaServizio();
        // la 3D lascia l'area (la scheda e il pannello Servizi dell'area se ne vanno, onArea)
        if (window.Vista3D && window.Vista3D.lente) window.Vista3D.lente("15", { tocco: tocco15, margini: margini15 });
        avvisoPiste();
      }
      if (da.modo) q15.modo = da.modo === "bici" && VERSIONI.bici ? "bici" : "piedi";
      // da un link (modo) e' un ripristino: le statistiche contano solo l'accensione di chi visita
      if (da.punto) {
        if (!q15.attivo) q15Attiva(true, !!da.modo);
        q15Piazza(da.punto, true);
      } else if (!q15.attivo) q15Attiva(false, !!da.modo);
      else if (nuova) quindiciA3D("tutto", true);
      scriviHash(null);
    }
    function esci15() {
      if (lente3d !== "15") return;
      lente3d = "quartieri";
      if (q15.attivo) q15Disattiva2D();
      lenteSegna("quartieri");
      if (window.Vista3D && window.Vista3D.lente) window.Vista3D.lente("quartieri");
      avvisoPiste();
      var s = (window.Vista3D && window.Vista3D.selezione && window.Vista3D.selezione()) || pendente || { tipo: "roma" };
      // elenco e menu tornano sulla selezione della 3D (nella lente un'area scelta spostava solo il punto)
      scriviHash(s); cornice3d(s); elencoSegue(s);
    }
    // vaiLente della 2D a 3D aperta (guida3D.lente): Quartieri, 15 minuti, Ciclabili, Trasporti, Acqua e Caldo restano in 3D
    function lenteIn3D(nome, opz) {
      if (nome !== "quartieri" && nome !== "15" && nome !== "ciclabili" && nome !== "trasporti" && nome !== "acqua" && nome !== "caldo") return false;
      if (nome === "15" && !VERSIONI.rete) return false;
      if (nome === "ciclabili" && !VERSIONI.biciplan) return false;
      if (nome === "trasporti" && !VERSIONI.tpl) return false;
      if (nome === "acqua" && !VERSIONI.acqua) return false;
      if (nome === "caldo" && !VERSIONI.caldo) return false;
      if (nome === lente3d) {
        // "Quartieri" lascia anche la 3D piatta della Caccia ai muri (i disegni restano per dopo)
        if (nome === "quartieri" && V3().stato && window.Vista3D.stato().lente === "caccia") window.Vista3D.lente("quartieri");
        return true;
      }
      var persona = !(opz && (opz.daHash || opz.silenzioso));
      if (nome === "15") entra15({});
      else if (nome === "ciclabili") entraCicl({});
      else if (nome === "trasporti") entraTrasp({});
      else if (nome === "acqua") entraAcqua({});
      else if (nome === "caldo") entraCaldo({});
      else { esci15(); esciCicl(); esciTrasp(); esciAcqua(); esciCaldo(); }
      if (persona) traccia("lente", { nome: nome });
      return true;
    }
    function tocco15(ll) { q15Piazza(L.latLng(ll.lat, ll.lng), true); }
    function margini15() {
      return marginiLente(q15Panel.classList.contains("visible") && !q15Panel.classList.contains("ceduto") ? q15Panel : null);
    }
    // px della 3D coperti dalla 2D nella lente: barra e lenti in alto, il pannello della lente
    // (pannello, o null) a destra (desktop) o in basso (telefono)
    function marginiLente(pannello) {
      var w = contenitore ? contenitore.getBoundingClientRect() : null, m = { top: 0, right: 0, bottom: 0, left: 0 };
      if (!w || !w.height) return m;
      ["barra-mappa", "lenti"].forEach(function (id) {
        var el = document.getElementById(id), cs = el && getComputedStyle(el);
        if (!el || cs.display === "none" || cs.visibility === "hidden") return;
        var r = el.getBoundingClientRect();
        if (r.width && r.height && r.top < w.top + w.height / 2) m.top = Math.max(m.top, Math.round(r.bottom - w.top));
      });
      var p = pannello ? pannello.getBoundingClientRect() : null;
      if (p && p.width && p.height) {
        if (mqTelefono.matches) m.bottom = Math.max(0, Math.round(w.bottom - p.top));
        else m.right = Math.max(0, Math.round(w.right - p.left));
      }
      return m;
    }
    // Una via cercata nella lente: il punto va sulla via (il suo vertice piu' vicino al centro
    // del tracciato), come mostraVia della 2D coi 15 minuti accesi.
    function via15(v) {
      if (suMobile()) chiudiDrawer();
      lineeVia(v).then(function (linee) {
        if (!in15()) return;
        var b = [Infinity, Infinity, -Infinity, -Infinity], meglio = null, d = Infinity;
        linee.forEach(function (l) { l.forEach(function (q) { b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }); });
        var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
        linee.forEach(function (l) { l.forEach(function (q) { var dd = (q[0] - cx) * (q[0] - cx) + (q[1] - cy) * (q[1] - cy); if (dd < d) { d = dd; meglio = q; } }); });
        if (meglio) q15Piazza(L.latLng(meglio[1], meglio[0]), true); else avviso("La via non si è trovata.");
      }).catch(function () { if (in15()) avviso("La via non si è caricata: riprova più tardi."); });
    }
    quindiciA3D = function (cosa, inquadra) {
      if (!in15() || !window.Vista3D || !window.Vista3D.quindici) return;
      if (cosa === null) { window.Vista3D.quindici(null); return; }
      var d = {}, tutto = cosa === "tutto";
      if (tutto || cosa === "punto") { var p = q15.attivo && q15.marker ? q15.marker.getLatLng() : null; d.punto = p ? { lng: p.lng, lat: p.lat } : null; }
      if (tutto || cosa === "linee") d.linee = (q15.linee || []).map(function (l) { return l.map(function (q) { return [q[1], q[0]]; }); });
      if (tutto || cosa === "servizi") d.servizi = q15.attivo ? serviziFocusCorrenti.map(function (x) { return { props: x.props, latlng: { lat: x.latlng.lat, lng: x.latlng.lng } }; }) : [];
      if (inquadra) d.inquadra = true;
      window.Vista3D.quindici(d);
    };
    // ---------- Lente Ciclabili in 3D ----------
    // Come i 15 minuti: "Ciclabili" non torna in 2D. La 3D passa alla modalita' piatta
    // (Vista3D.lente) e la lente resta quella della 2D (lenteSegna: pannello #lente-ciclabili,
    // caselle, scheda, ricerca, timeline), accesa anche sulla Leaflet coperta. Strati, linee
    // accese, via cercata e inquadrature arrivano alla 3D da biciplanA3D (Vista3D.biciplan); il
    // tocco sulla 3D porta la tratta (o la linea di OSM) toccata e apre la stessa scheda della 2D.
    // La timeline e' della 2D: un anno diverso da Oggi torna in 2D, con la lente accesa.
    // "Quartieri", Esc e l'indietro del telefono (a scheda chiusa) tornano alla 3D di prima
    // (esciCicl); il tasto 2D lascia la 2D nella lente, sul punto che la 3D guardava (#ciclabili).
    function inCicl() { return aperta && lente3d === "ciclabili"; }
    // lo stato della 2D, tenuto anche a 3D chiusa: entrando nella lente la 3D lo riceve intero
    var bpPer3D = { linee: null, sel: null, via: null };
    // le linee [lat, lon] della 2D (una linea o un array di linee) in [lon, lat]
    function lonLatLinee(x) {
      if (!x || !x.length) return [];
      var linee = typeof x[0][0] === "number" ? [x] : x;
      return linee.map(function (l) { return l.map(function (q) { return [q[1], q[0]]; }); });
    }
    function lineePer3D() {
      if (!bp.pronto || !cicl.g) return null;
      if (!bpPer3D.linee) {
        bpPer3D.linee = {
          tratte: bp.dati.t.map(function (t) { return { i: t.i, g: t.g, l: t.l || 0, linee: lonLatLinee(t.ll) }; }),
          piste: lonLatLinee(cicl.g.piste), corsie: lonLatLinee(cicl.g.corsie)
        };
      }
      return bpPer3D.linee;
    }
    function selPer3D(pezzi) {
      return pezzi ? pezzi.map(function (p) { return { linee: lonLatLinee(p.ll), colore: p.colore, puntini: !!p.puntini, corsia: !!p.corsia }; }) : null;
    }
    function riquadro(linee) {
      var b = [Infinity, Infinity, -Infinity, -Infinity];
      linee.forEach(function (x) {
        lonLatLinee(x).forEach(function (l) { l.forEach(function (q) { b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }); });
      });
      return b;
    }
    function accesoPer3D() { return { fatte: !!bp.acceso.fatte, corso: !!bp.acceso.corso, previste: !!bp.acceso.previste, grab: !!bp.acceso.grab }; }
    // tutto lo stato della lente alla 3D (entrata, dati arrivati, caselle)
    function biciplanTutto() {
      if (!inCicl() || !window.Vista3D || !window.Vista3D.biciplan) return;
      var linee = lineePer3D();
      if (!linee) return;
      window.Vista3D.biciplan({ linee: linee, acceso: accesoPer3D(), sel: bpPer3D.sel, via: bpPer3D.via });
    }
    biciplanA3D = function (cosa, a, b) {
      if (cosa === "sel") bpPer3D.sel = selPer3D(a);
      else if (cosa === "via") bpPer3D.via = a ? lonLatLinee(a) : null;
      if (!inCicl() || !window.Vista3D || !window.Vista3D.biciplan) return false;
      if (cosa === "strati") {
        // la timeline e' della 2D: fuori da Oggi si torna in 2D, con la lente e l'anno
        if (bp.anno !== "oggi") { torna2D(); return false; }
        biciplanTutto();
      } else if (cosa === "sel") window.Vista3D.biciplan({ sel: bpPer3D.sel });
      else if (cosa === "via") window.Vista3D.biciplan({ via: bpPer3D.via });
      else if (cosa === "inquadra" || cosa === "tieni") {
        // linee: un array di linee [lat, lon] (bpInquadra la riceve anche piatta: una linea sola)
        var gruppi = a && a.length && typeof a[0][0] === "number" ? [a] : (a || []);
        window.Vista3D.biciplan({ inquadra: { box: riquadro(gruppi), zoomMax: cosa === "tieni" ? null : (b && b.maxZoom) || 16, seFuori: cosa === "tieni" } });
      } else if (cosa === "hash") {
        if (history.replaceState) history.replaceState(history.state, "", "#3d/" + String(a || "#ciclabili").slice(1));
      }
      return true;
    };
    // L'hash della lente nella 2D: la scheda accesa (tratta o GRAB), se c'e'
    function hashCicl() {
      var d = bpSchedaEl.dataset;
      return "#ciclabili" + (d.tipo === "tratta" && d.tratta ? "=" + d.tratta : (d.tipo === "grab" ? "=grab" : ""));
    }
    // centro e zoom della 3D per la Leaflet (le tessere della 3D sono da 512 px: uno zoom in piu')
    function vistaDella3D() {
      var m = window.Vista3D && window.Vista3D.mappa && window.Vista3D.mappa();
      if (!m) return null;
      var c = m.getCenter();
      return { centro: L.latLng(c.lat, c.lng), zoom: Math.round(m.getZoom() + 1) };
    }
    // da: { resto } (dal link #3d/ciclabili=<resto>) o { vista2D: [ovest, sud, est, nord] } (la
    // 3D aperta dalla lente della 2D: la camera parte da li'), facoltativo
    function entraCicl(da) {
      da = da || {};
      if (!aperta || !VERSIONI.biciplan) return;
      if (lente3d !== "ciclabili") {
        var era15 = lente3d === "15";
        if (lente3d === "trasporti") lasciaTrasp();
        lente3d = "ciclabili";
        chiudiSchedaServizio();
        chiudiLivelli();
        // dai 15 minuti: il calcolo si spegne (la 3D toglie il suo disegno cambiando lente)
        if (era15 && q15.attivo) q15Disattiva2D();
        if (window.Vista3D && window.Vista3D.lente) window.Vista3D.lente("ciclabili", { tocco: toccoCicl, margini: marginiCicl });
        avvisoPiste();
        // la lente della 2D: pannello, caselle e dati (gia' accesa se la 3D si apre dalla lente)
        lenteSegna("ciclabili");
      }
      scriviHash(null);
      bpCarica().then(function () {
        if (!inCicl()) return;
        biciplanTutto();
        if (da.resto) bpDaHash("ciclabili=" + da.resto);
        else if (da.vista2D) window.Vista3D.biciplan({ inquadra: { box: da.vista2D, zoomMax: 17 } });
      }, function () {
        if (!inCicl()) return;
        avviso(BP_AVVISO);
        esciCicl();
      });
    }
    function esciCicl() {
      if (lente3d !== "ciclabili") return;
      lente3d = "quartieri";
      // spegne la lente della 2D (scheda, pannello, strati): la 3D torna a Quartieri
      lenteSegna("quartieri");
      if (window.Vista3D && window.Vista3D.lente) window.Vista3D.lente("quartieri");
      avvisoPiste();
      var s = (window.Vista3D && window.Vista3D.selezione && window.Vista3D.selezione()) || pendente || { tipo: "roma" };
      scriviHash(s); cornice3d(s); elencoSegue(s);
    }
    // Il tocco sulla 3D: la tratta del Biciplan, poi la linea di OSM, come la 2D (bp.tocco e il
    // clic sulla mappa); a vuoto chiude la scheda o la via cercata.
    function toccoCicl(ll) {
      if (!bp.pronto || bp.anno !== "oggi") return;
      var p = ll && ll.pista, t = p && p.tratta != null ? bp.perId[p.tratta] : null;
      if (t) { bp.tocco(t, null); return; }
      var lst = p && p.osm && cicl.g ? (p.osm.c ? cicl.g.corsie : cicl.g.piste) : null, l = lst && lst[p.osm.i];
      if (l) { bpSchedaOsm({ tipo: p.osm.c ? "Corsia" : "Pista", ll: l, b: L.latLngBounds(l) }); bpTieniSopra([l]); return; }
      if (bpSch.tipo) bpChiudiScheda();
      else if (bpSch.viaOn) bpSpegni();
    }
    function marginiCicl() { return marginiLente(bpEl.hidden ? null : bpEl); }

    // ---------- Lente Acqua in 3D ----------
    // Come Ciclabili: "Acqua" non torna in 2D. La 3D passa alla modalita' piatta (Vista3D.lente) e
    // la lente resta quella della 2D (lenteSegna: pannello #lente-acqua, filtri, schede, Vicino a
    // me). Punti, filtri, punti accesi e camera arrivano alla 3D da acquaA3D (Vista3D.acqua); il
    // tocco sulla 3D porta la chiave del punto sotto il dito (ll.acqua) e apre la stessa scheda della
    // 2D. "Quartieri", Esc e l'indietro del telefono (a scheda chiusa) tornano alla 3D di prima
    // (esciAcqua); il tasto 2D lascia la 2D nella lente, con la stessa scheda e sul punto che la 3D
    // guardava (#acqua=...).
    function inAcqua() { return aperta && lente3d === "acqua"; }
    // lo stato della 2D, tenuto anche a 3D chiusa: entrando nella lente la 3D lo riceve intero
    var aqPer3D = { punti: null, sel: null };
    function puntiAcquaPer3D() {
      if (!aq.pronto) return null;
      if (!aqPer3D.punti) {
        aqPer3D.punti = aq.punti.map(function (p) { return { k: p.k, g: p.g === "nasoni" ? 0 : (p.g === "altre" ? 1 : 2), lon: p.lon, lat: p.lat }; });
      }
      return aqPer3D.punti;
    }
    function lonLatPunti(punti) { return (punti || []).map(function (p) { return [p.lon, p.lat]; }); }
    function acquaTutto() {
      if (!inAcqua() || !V3().acqua) return;
      var punti = puntiAcquaPer3D();
      if (!punti) return;
      window.Vista3D.acqua({ punti: punti, filtri: Object.assign({}, aq.filtri), sel: aqPer3D.sel });
    }
    acquaA3D = function (cosa, a, b) {
      // i punti accesi si tengono sempre: entrando nella lente la 3D li riceve
      if (cosa === "sel") aqPer3D.sel = a ? { punti: lonLatPunti(a.punti), pos: a.pos ? [a.pos[1], a.pos[0]] : null } : null;
      else if (cosa === "vicino") aqPer3D.sel = { punti: lonLatPunti(b), pos: a ? [a.lng, a.lat] : null };
      if (!inAcqua() || !V3().acqua) return false;
      if (cosa === "strati") acquaTutto();
      else if (cosa === "sel" || cosa === "vicino") window.Vista3D.acqua({ sel: aqPer3D.sel });
      else if (cosa === "inquadra") {
        if (!a || !a.isValid || !a.isValid()) return true;
        window.Vista3D.acqua({ inquadra: { box: [a.getWest(), a.getSouth(), a.getEast(), a.getNorth()], zoomMax: b || 17 } });
      } else if (cosa === "centro") window.Vista3D.acqua({ inquadra: { centro: [a[1], a[0]], zoom: b } });
      else if (cosa === "hash") {
        var h = "#3d/" + String(a || "#acqua").slice(1);
        if (history.replaceState && location.hash !== h) history.replaceState(history.state, "", h);
      }
      return true;
    };
    // da: { resto } (dal link #3d/acqua=<resto>) o { vista2D: [ovest, sud, est, nord] } (la 3D
    // aperta dalla lente della 2D: la camera parte da li'), facoltativo
    function entraAcqua(da) {
      da = da || {};
      if (!aperta || !VERSIONI.acqua) return;
      // la lente della 2D gia' accesa coi dati pronti: l'hash del link lo legge aqDaHash da qui;
      // altrimenti lo legge l'aggancio (registraLente) a dati arrivati
      var legge2D = !(lente === "acqua" && aq.pronto);
      if (lente3d !== "acqua") {
        var era15 = lente3d === "15";
        if (lente3d === "trasporti") lasciaTrasp();
        lente3d = "acqua";
        chiudiSchedaServizio();
        chiudiLivelli();
        if (era15 && q15.attivo) q15Disattiva2D();
        if (V3().lente) window.Vista3D.lente("acqua", { tocco: toccoAcqua, margini: marginiAcqua });
        avvisoPiste();
      }
      if (da.resto != null && history.replaceState) history.replaceState(history.state, "", "#3d/acqua" + (da.resto ? "=" + da.resto : ""));
      // la lente della 2D: pannello, filtri e dati (gia' accesa se la 3D si apre dalla lente)
      lenteSegna("acqua");
      if (da.resto == null) scriviHash(null);
      acquaTutto();
      if (!legge2D && da.resto != null) aqDaHash("acqua" + (da.resto ? "=" + da.resto : ""));
      // dalla lente della 2D: con un punto aperto la camera ci va, se no lo stesso riquadro della 2D
      else if (da.resto == null) {
        var st = aq.scheda;
        if (st && st.tipo === "punto") acquaA3D("centro", [st.p.lat, st.p.lon], 17);
        else if (st && st.tipo === "vicino") {
          var b = L.latLngBounds([st.ll]);
          st.vic.forEach(function (x) { b.extend([x.p.lat, x.p.lon]); });
          acquaA3D("inquadra", b.pad(0.2));
        }
        else if (da.vista2D) window.Vista3D.acqua({ inquadra: { box: da.vista2D, zoomMax: 17 } });
      }
    }
    function esciAcqua() {
      if (lente3d !== "acqua") return;
      lente3d = "quartieri";
      // spegne la lente della 2D (scheda, pannello, strati): la 3D torna a Quartieri
      lenteSegna("quartieri");
      if (V3().lente) window.Vista3D.lente("quartieri");
      avvisoPiste();
      var s = (window.Vista3D && window.Vista3D.selezione && window.Vista3D.selezione()) || pendente || { tipo: "roma" };
      scriviHash(s); cornice3d(s); elencoSegue(s);
    }
    // Il tocco sulla 3D, come il clic sulla mappa della 2D: il punto sotto il dito (ll.acqua, la
    // sua chiave, cercato dalla 3D fra quelli accesi); a vuoto chiude la scheda.
    function toccoAcqua(ll) {
      if (!aq.pronto || !ll) return;
      var p = ll.acqua ? aq.perChiave[ll.acqua] : null;
      if (p) aqApriPunto(p, { senzaVolo: true });
      else if (aq.scheda) aqChiudiScheda();
    }
    // come marginiTrasp: sul telefono il foglio della lente in basso, all'altezza del suo gradino
    function marginiAcqua() {
      var m = marginiLente(aqEl.hidden ? null : aqEl);
      if (aqEl.hidden || !mqTelefono.matches || !contenitore) return m;
      var cb = aqEl.offsetParent ? aqEl.offsetParent.clientHeight : contenitore.clientHeight;
      var alto = aqGradino() === "chiuso" ? aqEl.offsetHeight : Math.min(aqEl.scrollHeight, Math.min(0.55 * window.innerHeight, cb - 150));
      m.bottom = Math.max(m.bottom, Math.round(alto));
      return m;
    }

    // ---------- Lente Caldo in 3D ----------
    // Come Acqua: "Caldo" non torna in 2D. La lente resta quella della 2D (pannello #lente-caldo,
    // Caldo | Verde, scheda); alla 3D piatta arrivano da caldoA3D i colori delle aree, l'area scelta
    // e la camera (Vista3D.caldo). Il tocco apre la scheda dell'area sotto il dito, la stessa della 2D.
    function inCaldo() { return aperta && lente3d === "caldo"; }
    // i colori della vista accesa: un oggetto nuovo solo quando la vista cambia
    var cvPer3D = { vista: null, aree: null };
    function areeCaldoPer3D() {
      if (cvPer3D.vista !== cv.vista) {
        var aree = {};
        QUARTIERI.features.forEach(function (f) { var st = cvStileArea(f); aree[f.properties.codice] = { c: st.fillColor, op: st.fillOpacity }; });
        cvPer3D.vista = cv.vista; cvPer3D.aree = aree;
      }
      return cvPer3D.aree;
    }
    caldoA3D = function (cosa, a, b) {
      if (!inCaldo() || !V3().caldo) return false;
      if (cosa === "aree") { if (cv.pronto) window.Vista3D.caldo({ aree: areeCaldoPer3D(), scelta: cv.area }); }
      else if (cosa === "scelta") window.Vista3D.caldo({ scelta: cv.area });
      else if (cosa === "inquadra") {
        if (a && a.isValid && a.isValid()) window.Vista3D.caldo({ inquadra: { box: [a.getWest(), a.getSouth(), a.getEast(), a.getNorth()], zoomMax: b || 14 } });
      } else if (cosa === "hash") {
        var h = "#3d/" + String(a || "#caldo").slice(1);
        if (history.replaceState && location.hash !== h) history.replaceState(history.state, "", h);
      }
      return true;
    };
    // da: { resto } (dal link #3d/caldo=<resto>) o { vista2D: [ovest, sud, est, nord] } (la 3D
    // aperta dalla lente della 2D: la camera parte da li'), facoltativo
    function entraCaldo(da) {
      da = da || {};
      if (!aperta || !VERSIONI.caldo) return;
      // coi dati gia' pronti nella lente l'hash del link lo legge cvDaHash da qui; altrimenti lo
      // legge l'aggancio (registraLente) a dati arrivati
      var legge2D = !(lente === "caldo" && cv.pronto);
      if (lente3d !== "caldo") {
        var era15 = lente3d === "15";
        if (lente3d === "trasporti") lasciaTrasp();
        lente3d = "caldo";
        chiudiSchedaServizio();
        chiudiLivelli();
        if (era15 && q15.attivo) q15Disattiva2D();
        if (V3().lente) window.Vista3D.lente("caldo", { tocco: toccoCaldo, margini: marginiCaldo });
        avvisoPiste();
      }
      if (da.resto != null && history.replaceState) history.replaceState(history.state, "", "#3d/caldo" + (da.resto ? "=" + da.resto : ""));
      lenteSegna("caldo");
      if (da.resto == null) scriviHash(null);
      caldoA3D("aree");
      if (!legge2D && da.resto != null) cvDaHash("caldo" + (da.resto ? "=" + da.resto : ""));
      else if (da.resto == null && da.vista2D) window.Vista3D.caldo({ inquadra: { box: da.vista2D, zoomMax: 17 } });
    }
    function esciCaldo() {
      if (lente3d !== "caldo") return;
      lente3d = "quartieri";
      // spegne la lente della 2D (scheda, pannello, strato): la 3D torna a Quartieri
      lenteSegna("quartieri");
      if (V3().lente) window.Vista3D.lente("quartieri");
      avvisoPiste();
      var s = (window.Vista3D && window.Vista3D.selezione && window.Vista3D.selezione()) || pendente || { tipo: "roma" };
      scriviHash(s); cornice3d(s); elencoSegue(s);
    }
    // Il tocco sulla 3D: l'area del punto (quartiere o rione prima della zona funzionale, come la
    // 2D); fuori Roma chiude la scheda.
    function toccoCaldo(ll) {
      if (!cv.pronto || !ll) return;
      var e = areaDelPunto(L.latLng(ll.lat, ll.lng));
      if (e) cvApriArea(String(e.feature.properties.codice));
      else cvChiudiScheda();
    }
    // come marginiAcqua: sul telefono il foglio della lente in basso, all'altezza del suo gradino
    function marginiCaldo() {
      var m = marginiLente(cvEl.hidden ? null : cvEl);
      if (cvEl.hidden || !mqTelefono.matches || !contenitore) return m;
      var cb = cvEl.offsetParent ? cvEl.offsetParent.clientHeight : contenitore.clientHeight;
      var alto = cvGradino() === "chiuso" ? cvEl.offsetHeight : Math.min(cvEl.scrollHeight, Math.min(0.55 * window.innerHeight, cb - 150));
      m.bottom = Math.max(m.bottom, Math.round(alto));
      return m;
    }

    // ---------- Lente Trasporti in 3D ----------
    // Come Ciclabili: "Trasporti" non torna in 2D. La 3D passa alla modalita' piatta
    // (Vista3D.lente) e la lente resta quella della 2D (lenteSegna: pannello #lente-trasporti, filtri,
    // Rete | Copertura, schede con la pila, ricerca, Vicino a te, mezzi dal vivo; sul telefono il
    // foglio dal basso), accesa anche sulla Leaflet coperta, che pero' non si muove e non disegna i
    // mezzi. Ogni cambio di stato della 2D passa da trasportiA3D (template, blocco "Lente Trasporti")
    // e arriva alla 3D con Vista3D.trasporti, a pezzi e una volta per giro (mandaTp); i mezzi li
    // disegna la 3D chiedendo a ogni fotogramma fonteMezzi, che usa il calcolo della 2D
    // (vvFotogramma). Il tocco sulla 3D (toccoTrasp) apre le stesse schede della 2D. Il riquadro del
    // mezzo (desktop) passa dentro la 3D e segue il mezzo con Vista3D.proietta.
    // "Quartieri", Esc e l'indietro del telefono (senza riquadro ne' scheda) tornano alla 3D di
    // prima (esciTrasp); il tasto 2D lascia la 2D nella lente, con la stessa scheda e sul punto che
    // la 3D guardava (#trasporti=...).
    function inTrasp() { return aperta && lente3d === "trasporti"; }
    function V3() { return window.Vista3D || {}; }
    // Lo stato per la 3D, tenuto anche a 3D chiusa (entrando la 3D lo riceve intero): la rete
    // convertita una volta, i colori della Copertura una volta per indice, la linea accesa (com'e'
    // arrivata, convertita solo se serve), fermata, Vicino a te, i mezzi in arrivo gia' detti.
    var tpPer3D = {
      rete: null, aree: null, areeDi: null, accesa: null, accesaConv: null, fermata: null, vicino: null,
      inquadra: null, arrivoDi: null, sporchi: {}, giro: false, mezzi: false, inLente: false
    };
    // La 3D ha la lente Trasporti (entraTrasp l'ha chiesta a Vista3D.lente): prima, durante "Preparo
    // la vista 3D", Vista3D puo' mancare o essere quella di un'apertura chiusa, e cio' che le si manda
    // si perde. Fino ad allora le parti restano da mandare (sporchi, inquadra) e i mezzi alla Leaflet.
    function prontaTp() { return inTrasp() && tpPer3D.inLente && !!window.Vista3D; }
    function retePer3D() {
      if (!tp.pronto) return null;
      if (!tpPer3D.rete) {
        // colori e tratteggio come tpCostruisciRete: bus, notturne, Cotral e tram nel colore del tipo,
        // metro e treni nel loro; m: i tipi che passano dalla fermata (bit di TP_BIT: metro 1, treno 2,
        // tram 4, bus e notturne 8, Cotral 16), c: il colore del suo bordo nella 2D
        tpPer3D.rete = {
          linee: tp.linee.filter(function (l) { return l.ll.length; }).map(function (l) {
            return { i: l.i, k: l.k, colore: l.k === "metro" || l.k === "treno" ? l.colore : TP_COLORE[l.k] || TP_COLORE.bus, st: !!l.st, linee: lonLatLinee(l.ll) };
          }),
          fermate: tp.fermate.map(function (f) { return { i: f.i, lon: f.lon, lat: f.lat, lv: tp.lv[f.i], m: tp.M[f.i], c: tp.col[f.i] }; })
        };
      }
      return tpPer3D.rete;
    }
    function coperturaPer3D() {
      if (!tp.indice) return null;
      if (tpPer3D.areeDi !== tp.indice) {
        var aree = {};
        QUARTIERI.features.forEach(function (f) { var st = tpStileArea(f); aree[f.properties.codice] = { c: st.fillColor, op: st.fillOpacity }; });
        tpPer3D.aree = aree; tpPer3D.areeDi = tp.indice;
      }
      return { aree: tpPer3D.aree, scelta: tp.area };
    }
    function accesaPer3D() {
      var a = tpPer3D.accesa;
      if (!a) return null;
      if (!tpPer3D.accesaConv) {
        var l = a.l;
        tpPer3D.accesaConv = {
          linee: lonLatLinee(a.ll), colore: l.k === "bus" || l.k === "nott" ? l.coloreSigla : l.colore, tratteggio: !!l.st, coloreSigla: l.coloreSigla,
          fermate: a.punti.map(function (x) { var f = tp.fermate[x.i]; return { lon: f.lon, lat: f.lat, capo: !!x.capo }; })
        };
      }
      return tpPer3D.accesaConv;
    }
    function vicinoPer3D() {
      var v = tpPer3D.vicino;
      return v ? { punto: [v.ll.lng, v.ll.lat], raggio: TP_VICINO_M, fermate: v.vic.map(function (x) { var f = tp.fermate[x.i]; return [f.lon, f.lat]; }) } : null;
    }
    // Le parti cambiate, alla 3D in un solo Vista3D.trasporti a fine giro (una linea accesa passa da
    // tpPuliscoSel, tpAccendiLinea, tpSegnaFermata e tpInquadra: un invio solo, inquadratura compresa).
    function segnaTp(parte) {
      tpPer3D.sporchi[parte] = true;
      if (!inTrasp() || tpPer3D.giro) return;
      tpPer3D.giro = true;
      Promise.resolve().then(mandaTp);
    }
    function mandaTp() {
      tpPer3D.giro = false;
      // fuori dalla lente niente da mandare: lo stato resta, entrando la 3D lo riceve intero
      if (!inTrasp()) { tpPer3D.sporchi = {}; return; }
      // 3D non ancora pronta: le parti restano segnate, le manda trasportiTutto da entraTrasp
      if (!prontaTp() || !V3().trasporti) return;
      var s = tpPer3D.sporchi, d = {}, c;
      if (s.strati) {
        if (tp.pronto) d.rete = retePer3D();
        d.attivi = { metro: !!tp.attivi.metro, tram: !!tp.attivi.tram, bus: !!tp.attivi.bus, cotral: !!tp.attivi.cotral, treno: !!tp.attivi.treno };
        d.vista = tp.vista;
      }
      if ((s.strati || s.copertura) && (c = coperturaPer3D())) d.copertura = c;
      if (s.accesa) d.accesa = accesaPer3D();
      if (s.fermata) d.fermata = tpPer3D.fermata;
      if (s.vicino) d.vicino = vicinoPer3D();
      if (s.arrivo) d.arrivo = tpPer3D.arrivoDi ? Object.keys(tpPer3D.arrivoDi) : null;
      if (s.inquadra && tpPer3D.inquadra) d.inquadra = tpPer3D.inquadra;
      if (s.tutto) d.fotogramma = fotogrammaTrasp;
      if (Object.keys(d).length) window.Vista3D.trasporti(d);
      // mandate: solo ora si tolgono dagli sporchi (e l'inquadratura, detta una volta)
      Object.keys(s).forEach(function (k) { delete tpPer3D.sporchi[k]; });
      if (d.inquadra && tpPer3D.inquadra === d.inquadra) tpPer3D.inquadra = null;
    }
    // tutto lo stato alla 3D (entrata nella lente), subito
    function trasportiTutto() {
      ["strati", "copertura", "accesa", "fermata", "vicino", "arrivo", "tutto"].forEach(function (k) { tpPer3D.sporchi[k] = true; });
      // un'inquadratura chiesta mentre la 3D si preparava (link freddo) parte adesso
      if (tpPer3D.inquadra) tpPer3D.sporchi.inquadra = true;
      var f = vvFiltro();
      tpPer3D.arrivoDi = f.arrivi || null;
      mandaTp();
    }
    // [lat, lon] (o L.LatLng) in un riquadro piccolo [ovest, sud, est, nord]: "tienilo in vista"
    function riquadroDi(p) {
      var la = p.lat != null ? p.lat : p[0], lo = p.lng != null ? p.lng : p[1], d = 0.0004;
      return [lo - d, la - d, lo + d, la + d];
    }
    trasportiA3D = function (cosa, a, b) {
      // lo stato si tiene sempre (anche a 3D chiusa): entrando nella lente la 3D lo riceve intero
      if (cosa === "accesa") { tpPer3D.accesa = { l: a, ll: b, punti: arguments[3] || [] }; tpPer3D.accesaConv = null; segnaTp("accesa"); }
      else if (cosa === "pulisci") {
        tpPer3D.accesa = tpPer3D.accesaConv = tpPer3D.fermata = tpPer3D.vicino = null;
        ["accesa", "fermata", "vicino", "copertura"].forEach(segnaTp);
      }
      else if (cosa === "fermata") { tpPer3D.fermata = a ? { lon: a.lon, lat: a.lat } : null; segnaTp("fermata"); }
      else if (cosa === "vicino") { tpPer3D.vicino = a ? { ll: a, vic: b || [] } : null; segnaTp("vicino"); }
      else if (cosa === "copertura" || cosa === "strati") segnaTp(cosa);
      if (!inTrasp()) return false;
      var V = V3();
      if (cosa === "inquadra") {
        if (!a || !a.isValid || !a.isValid()) return true;
        tpPer3D.inquadra = { box: [a.getWest(), a.getSouth(), a.getEast(), a.getNorth()], zoomMax: b || null };
        segnaTp("inquadra");
      } else if (cosa === "centro") {
        tpPer3D.inquadra = { centro: [a[1], a[0]], zoom: b };
        segnaTp("inquadra");
      } else if (cosa === "tieni") {
        // solo se il punto esce dallo spazio libero, senza avvicinarsi piu' di adesso
        var m = V.mappa && V.mappa();
        tpPer3D.inquadra = { box: riquadroDi(a), zoomMax: m ? m.getZoom() : null, seFuori: true };
        segnaTp("inquadra");
      } else if (cosa === "hash") {
        var h = "#3d/" + String(a || "#trasporti").slice(1);
        if (history.replaceState && location.hash !== h) history.replaceState(history.state, "", h);
      } else if (cosa === "vivo") {
        // i mezzi a vista (lente in Rete, interruttore acceso): la 3D chiede fonteMezzi a ogni
        // fotogramma. Il canvas della Leaflet esce solo quando la 3D li ha presi davvero.
        var su = !!a;
        if (su !== tpPer3D.mezzi && prontaTp() && V.mezzi) { V.mezzi(su ? fonteMezzi : null); tpPer3D.mezzi = su; }
        return su ? tpPer3D.mezzi : true;
      } else if (cosa === "mezzi") {
        // feed nuovo, scheda cambiata, arrivi alla fermata: i mezzi in arrivo (se cambiati) e un
        // disegno; finche' la 3D non ha i mezzi li anima la 2D
        var arr = vvFiltro().arrivi || null;
        if (arr !== tpPer3D.arrivoDi) { tpPer3D.arrivoDi = arr; segnaTp("arrivo"); }
        if (!tpPer3D.mezzi) return false;
        if (V.mezziSporchi) V.mezziSporchi();
      }
      return true;
    };
    // I mezzi per la 3D, una volta per fotogramma: le posizioni animate della 2D (vvFotogramma, tutti i
    // mezzi della scheda aperta e dei tipi accesi) in array paralleli riusati. ang: gradi da nord in
    // senso orario (NaN se ignota); stato: 1 acceso (il mezzo scelto, in arrivo alla fermata aperta),
    // 2 attenuato (non in arrivo, l'altra direzione della linea aperta), 0 gli altri; k: 0 bus, 1 tram,
    // 2 altro; colore: quello del bollino della 2D (in piu' del contratto). prossimo: fra quanti ms
    // serve il prossimo disegno, come vv.prossimo della 2D (0 subito, con una dissolvenza a schermo;
    // poi il tempo in cui il mezzo a schermo piu' veloce si sposta di un quarto di pixel, 16-250 ms).
    var mezzi3D = { n: 0, lon: [], lat: [], ang: [], alpha: [], stato: [], k: [], sigla: [], id: [], colore: [], muove: false, prossimo: 250 };
    var GRADI = 180 / Math.PI;
    // Il riquadro a schermo della 3D nel mondo di Leaflet a zoom 0 (vvMondo), con un margine, e la
    // scala dei px (zoom di MapLibre + 1: tessere da 512 px; l'inclinazione si trascura). Si rifa'
    // solo quando la camera si muove (move): a camera ferma nessuna allocazione per fotogramma.
    var schermo3D = { mappa: null, ok: false, x0: 0, y0: 0, x1: 0, y1: 0, s: 1 };
    function yMondo(la) { var sn = Math.sin(la * Math.PI / 180); return (0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * 256; }
    function aggiornaSchermo3D() {
      var m = V3().mappa && window.Vista3D.mappa(), q = schermo3D;
      if (!m) { q.ok = false; return false; }
      if (q.mappa !== m) { q.mappa = m; q.ok = false; m.on("move", function () { if (schermo3D.mappa === m) schermo3D.ok = false; }); }
      if (q.ok) return true;
      var b = m.getBounds();
      q.s = Math.pow(2, m.getZoom() + 1);
      var mg = 30 / q.s;
      q.x0 = (b.getWest() + 180) / 360 * 256 - mg; q.x1 = (b.getEast() + 180) / 360 * 256 + mg;
      q.y0 = yMondo(Math.min(85, b.getNorth())) - mg; q.y1 = yMondo(Math.max(-85, b.getSouth())) + mg;
      q.ok = true;
      return true;
    }
    function fonteMezzi() {
      var M = mezzi3D;
      if (!vv.acceso || !vv.lista.length) { M.n = 0; M.muove = false; M.prossimo = 250; return M; }
      var ora = vvOra(), F = vvFotogramma(ora, null), n = F.n, q = schermo3D, aSchermo = aggiornaSchermo3D(), vel = 0, sfuma = false;
      for (var i = 0; i < n; i++) {
        var v = F.v[i], a = vvAngolo(v), tipo = v.l ? v.l.k : "bus";
        // il ritmo (muove e prossimo) dai soli mezzi a schermo, come vvDisegna della 2D (senza la
        // mappa: tutti). La velocita' conta se il tragitto dell'animazione tocca lo schermo (dal punto
        // di partenza a quello d'arrivo): un mezzo che da fuori sta entrando tiene vivi i fotogrammi.
        // Uno fuori che si muove non li chiede: la sua posizione dipende solo dall'ora (vvPosiziona),
        // e al primo disegno dopo (camera mossa, feed nuovo, mezziSporchi) e' gia' al posto giusto.
        var an = v.anim;
        if (an && an.vel > vel && (!aSchermo || !(Math.max(an.x0, v.X) < q.x0 || Math.min(an.x0, v.X) > q.x1 || Math.max(an.y0, v.Y) < q.y0 || Math.min(an.y0, v.Y) > q.y1))) vel = an.vel;
        if ((v.via || (v.comp && ora - v.comp < VV_COMPARE)) && (!aSchermo || (v.x >= q.x0 && v.x <= q.x1 && v.y >= q.y0 && v.y <= q.y1))) sfuma = true;
        // il mondo di Leaflet a zoom 0 (vvMondo) in gradi
        M.lon[i] = v.x / 256 * 360 - 180;
        M.lat[i] = Math.atan(Math.sinh(Math.PI * (1 - 2 * v.y / 256))) * GRADI;
        M.ang[i] = a != null && isFinite(a) ? ((a * GRADI + 90) % 360 + 360) % 360 : NaN;
        M.alpha[i] = F.al[i];
        M.stato[i] = v === vv.sel || F.acc[i] === 1 ? 1 : F.acc[i] === 0 || !F.pieno[i] ? 2 : 0;
        M.k[i] = tipo === "tram" ? 1 : tipo === "metro" || tipo === "treno" ? 2 : 0;
        M.sigla[i] = vvSigla(v);
        M.id[i] = v.k;
        M.colore[i] = vvColore(v);
      }
      M.n = n;
      // a pagina nascosta (o con "riduci movimento", che salta) i mezzi stanno fermi
      M.muove = (vel > 0 || sfuma) && !document.hidden;
      // senza la mappa (non succede: la fonte la chiede la 3D) la scala di zoom 15 di Leaflet
      M.prossimo = sfuma ? 0 : vel > 0 ? vvLimita(0.25 / (vel * (aSchermo ? q.s : 32768)), 16, 250) : 250;
      return M;
    }
    // Dopo ogni disegno della 3D: il riquadro del mezzo segue il mezzo.
    function fotogrammaTrasp() { if (!vvBoxEl.hidden) vvBoxPosiziona(); }
    // Il riquadro del mezzo (desktop): nella lente dentro la 3D, sopra il mezzo proiettato (sotto, se
    // in alto non c'e' posto), fuori dal pannello; nascosto se il mezzo e' fuori dalla vista.
    // Riassegnata: i gestori della 2D (move, zoomend, vvFrame, vvBoxApri) la chiamano per nome.
    function boxIn3D() { if (contenitore && vvBoxEl.parentNode !== contenitore) contenitore.appendChild(vvBoxEl); }
    function boxIn2D() {
      var c = map.getContainer();
      if (vvBoxEl.parentNode !== c) c.appendChild(vvBoxEl);
      vvBoxEl.style.visibility = "";
    }
    var vvBoxPosiziona2D = vvBoxPosiziona;
    vvBoxPosiziona = function () {
      if (!inTrasp()) return vvBoxPosiziona2D.apply(this, arguments);
      if (vvBoxEl.hidden || !vv.sel || !contenitore) return;
      var v = vv.sel;
      if (!v.anim) { v.x = v.X; v.y = v.Y; }
      var lon = v.x / 256 * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * v.y / 256))) * GRADI;
      var p = V3().proietta ? V3().proietta([lon, lat]) : null;
      vvBoxEl.style.visibility = p ? "" : "hidden";
      if (!p) return;
      var W = contenitore.clientWidth, w = vvBoxEl.offsetWidth, h = vvBoxEl.offsetHeight, destra = tpEl.hidden || mqTelefono.matches ? 0 : tpEl.offsetWidth + 24;
      var x = vvLimita(p.x - w / 2, 8, Math.max(8, W - destra - w - 8)), y = p.y - h - 22;
      if (y < 8) y = p.y + 22;
      vvBoxEl.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
    };
    // Chiudendo il riquadro in 3D, senza piu' la riga da cui si era aperto il fuoco andrebbe alla
    // Leaflet coperta (vvBoxChiudi della 2D): va al pannello della lente.
    function fuocoLente() {
      return (tp.scheda && document.getElementById("tp-scheda-titolo")) || tpEl.querySelector(".tp-vista:not([hidden]) button[aria-pressed=true]:not([hidden])") ||
        (mqTelefono.matches ? tpManEl : tpCercaEl);
    }
    var vvBoxChiudi2D = vvBoxChiudi;
    vvBoxChiudi = function () {
      var r = vvBoxChiudi2D.apply(this, arguments);
      if (inTrasp() && document.activeElement === map.getContainer()) focalizza(fuocoLente());
      return r;
    };
    // il riquadro dentro la 3D: i gesti non arrivano alla mappa 3D (sulla Leaflet lo fa gia'
    // disableClickPropagation; MapLibre ascolta anche i pointer)
    ["pointerdown", "wheel"].forEach(function (t) { vvBoxEl.addEventListener(t, function (ev) { if (inTrasp()) ev.stopPropagation(); }, t === "wheel" ? { passive: true } : false); });
    // da: { resto } (dal link #3d/trasporti=<resto>) o { vista2D: [ovest, sud, est, nord] } (la 3D
    // aperta dalla lente della 2D: la camera parte da li'), facoltativo
    function entraTrasp(da) {
      da = da || {};
      if (!aperta || !VERSIONI.tpl) return;
      // la lente della 2D gia' accesa coi dati pronti: il suo aggancio non riparte, l'hash del link lo
      // legge tpDaHash da qui; altrimenti lo legge l'aggancio (registraLente) a dati arrivati
      var legge2D = !(lente === "trasporti" && tp.pronto);
      if (lente3d !== "trasporti") {
        var era15 = lente3d === "15";
        lente3d = "trasporti";
        chiudiSchedaServizio();
        chiudiLivelli();
        if (era15 && q15.attivo) q15Disattiva2D();
        if (V3().lente) window.Vista3D.lente("trasporti", { tocco: toccoTrasp, margini: marginiTrasp });
        tpPer3D.inLente = !!V3().lente;
        avvisoPiste();
        boxIn3D();
      }
      if (da.resto != null && history.replaceState) history.replaceState(history.state, "", "#3d/trasporti" + (da.resto ? "=" + da.resto : ""));
      // la lente della 2D: pannello, filtri e dati (gia' accesa se la 3D si apre dalla lente)
      lenteSegna("trasporti");
      if (da.resto == null) scriviHash(null);
      trasportiTutto();
      // i mezzi: il canvas della Leaflet esce, la 3D riceve fonteMezzi (se sono accesi e in Rete)
      vvAggiorna();
      if (!legge2D && da.resto != null) tpDaHash("trasporti" + (da.resto ? "=" + da.resto : ""));
      // dalla lente della 2D: con una scheda aperta la sua inquadratura (prima la camera finiva su
      // Roma), se no lo stesso riquadro della 2D
      else if (da.resto == null && !inquadraScheda() && da.vista2D) { tpPer3D.inquadra = { box: da.vista2D, zoomMax: 17 }; segnaTp("inquadra"); }
    }
    // L'inquadratura della scheda aperta, come la fa la 2D aprendola: linea (il percorso acceso,
    // tpInquadra), fermata (tpVaiAFermata), Vicino a te (le sue fermate), area (Copertura). Sotto il
    // riquadro del mezzo e gli avvisi, la scheda della pila. false: nessuna scheda da inquadrare.
    function inquadraScheda() {
      var st = tp.scheda, c = tp.storia[tp.storia.length - 1];
      if (st && (st.tipo === "mezzo" || st.tipo === "avvisi")) st = c || null;
      if (!st) return false;
      if (st.tipo === "linea") {
        var a = tpPer3D.accesa, pts = [];
        if (!a) return false;
        a.ll.forEach(function (x) { pts.push.apply(pts, x); });
        if (!pts.length) pts = a.punti.map(function (x) { return [tp.fermate[x.i].lat, tp.fermate[x.i].lon]; });
        if (!pts.length) return false;
        tpInquadra(L.latLngBounds(pts), 15);
        return true;
      }
      if (st.tipo === "fermata") {
        if (!tp.fermate[st.i]) return false;
        tpVaiAFermata(tp.fermate[st.i]);
        return true;
      }
      if (st.tipo === "vicino") {
        var ll = L.latLng(st.ll[0], st.ll[1]), vic = st.vic || tpVicineA(ll.lat, ll.lng), b = L.latLngBounds([ll]);
        vic.forEach(function (x) { b.extend([tp.fermate[x.i].lat, tp.fermate[x.i].lon]); });
        if (vic.length) tpInquadra(b.pad(0.15), 17); else trasportiA3D("centro", [ll.lat, ll.lng], 16);
        return true;
      }
      if (st.tipo === "area") {
        var e = entryDiCodice(st.codice);
        if (!e) return false;
        try { tpInquadra(e.layer.getBounds(), 15); } catch (x) { return false; }
        return true;
      }
      return false;
    }
    // lascia la lente dalla parte dell'aggancio: mezzi e riquadro tornano alla 2D (la 3D pulisce i
    // suoi strati cambiando lente o chiudendosi)
    function lasciaTrasp() {
      tpPer3D.sporchi = {}; tpPer3D.inquadra = null; tpPer3D.arrivoDi = null; tpPer3D.inLente = false;
      if (tpPer3D.mezzi) { try { if (V3().mezzi) window.Vista3D.mezzi(null); } catch (e) {} tpPer3D.mezzi = false; }
      try { if (V3().trasporti) window.Vista3D.trasporti({ fotogramma: null }); } catch (e) {}
      boxIn2D();
    }
    function esciTrasp() {
      if (lente3d !== "trasporti") return;
      lasciaTrasp();
      lente3d = "quartieri";
      // spegne la lente della 2D (scheda, mezzi, pannello, strati): la 3D torna a Quartieri
      lenteSegna("quartieri");
      if (V3().lente) window.Vista3D.lente("quartieri");
      avvisoPiste();
      var s = (window.Vista3D && window.Vista3D.selezione && window.Vista3D.selezione()) || pendente || { tipo: "roma" };
      scriviHash(s); cornice3d(s); elencoSegue(s);
    }
    // Il tocco sulla 3D, come il clic sulla mappa della 2D: il mezzo, poi la fermata, poi le linee
    // sotto il dito (ll.trasporti, cercati dalla 3D fra quelli a vista); a vuoto chiude la scheda. In
    // Copertura l'area del punto (quartiere o rione prima della zona funzionale, come la 2D).
    function toccoTrasp(ll) {
      if (!tp.pronto || !ll) return;
      if (tp.vista === "copertura") {
        var e = tp.indice ? areaDelPunto(L.latLng(ll.lat, ll.lng)) : null;
        if (e) tpApriArea(String(e.feature.properties.codice), { daMappa: true });
        else if (tp.scheda) tpChiudiScheda();
        return;
      }
      var t = ll.trasporti || {}, v = t.mezzo != null ? vv.mezzi[t.mezzo] : null;
      if (v) { vvSeleziona(v); return; }
      vvBoxChiudi();
      var conLinea = !!(tp.scheda && tp.scheda.tipo === "linea");
      // con una linea aperta la fermata toccata va in pila sopra la linea, che resta accesa
      if (t.fermata != null && tp.fermate[t.fermata]) { tpApriFermata(t.fermata, { daMappa: true, daScheda: conLinea }); return; }
      var linee = (t.linee || []).map(function (i) { return tp.linee[i]; }).filter(Boolean)
        .sort(function (x, y) { return TP_ORDINE[x.k] - TP_ORDINE[y.k] || x.i - y.i; });
      if (linee.length === 1 && conLinea && linee[0].i === tp.scheda.l) return;
      var punto = [ll.lat, ll.lng], daScheda = !!(tp.scheda && (tp.scheda.tipo === "linea" || tp.scheda.tipo === "fermata"));
      if (linee.length === 1) tpApriLinea(linee[0], { daScheda: daScheda, senzaZoom: false, punto: punto, tipo: "linea-da-mappa" });
      else if (linee.length) tpApriLineeQui(linee.map(function (l) { return l.i; }), punto, { daScheda: daScheda });
      else if (tp.scheda) tpChiudiScheda();
    }
    // Sul telefono il foglio cresce dopo che la camera e' partita: si sale al gradino "scheda" con
    // l'altezza che ha durante la transizione (0,28 s), e la scheda di una linea o di una fermata si
    // allunga quando arrivano percorso e orari. La camera lascia libero il foglio com'e' alla fine:
    // la scheda col suo contenuto (scrollHeight), quella che sta ancora caricando (.tp-attesa) e il
    // foglio aperto alla loro altezza massima (CSS del foglio: 55dvh e 78dvh, al massimo 100% - 150px).
    function marginiTrasp() {
      var m = marginiLente(tpEl.hidden ? null : tpEl);
      if (tpEl.hidden || !mqTelefono.matches || !contenitore) return m;
      var g = tpGradino(), cb = tpEl.offsetParent ? tpEl.offsetParent.clientHeight : contenitore.clientHeight, vh = window.innerHeight, alto = 0;
      if (g === "scheda") {
        var max = Math.min(0.55 * vh, cb - 150);
        alto = tpSchedaEl.querySelector(".tp-attesa") ? max : Math.min(max, tpEl.scrollHeight);
      } else if (g === "aperto") alto = Math.min(0.78 * vh, cb - 150);
      if (alto > m.bottom) m.bottom = Math.round(alto);
      return m;
    }

    // Riassegnate (chi le chiama per nome passa di qui). q15Piazza nella lente scrive #3d/15=
    // tenendo la voce di cronologia della 3D; q15Disattiva (x del pannello, foglio trascinato
    // giu') nella lente torna a Quartieri.
    var q15Piazza2D = q15Piazza;
    q15Piazza = function () {
      if (!in15()) return q15Piazza2D.apply(this, arguments);
      var st = history.state, r = q15Piazza2D.apply(this, arguments);
      if (history.replaceState) history.replaceState(st, "", hashDi(null));
      return r;
    };
    var q15Disattiva2D = q15Disattiva;
    q15Disattiva = function () {
      if (in15()) { esci15(); return; }
      return q15Disattiva2D.apply(this, arguments);
    };

    // ---------- Caccia ai muri in 3D ----------
    // Il gioco e' del template (cmDisegnaMappa, cmVola, cmVolaB): con la 3D aperta si gioca qui,
    // senza tornare in 2D. Lo stato del disegno si tiene sempre (la Leaflet coperta ha il suo
    // cmStrato) e la 3D lo riceve intero (Vista3D.caccia), anche quando si apre a partita in
    // corso; la camera chiesta parte con lui. Durante l'intro si aspetta che finisca.
    var caccia3D = { d: null, inquadra: null, attesa: false };
    // px della 3D coperti dalla card del gioco (sul lato che lascia piu' spazio: a sinistra su
    // desktop, in alto su telefono), con barra e lenti della 2D (marginiLente)
    function marginiCaccia() {
      var m = marginiLente(null), w = contenitore ? contenitore.getBoundingClientRect() : null;
      if (!w || !w.height) return m;
      // telefono: il cartiglio della 2D in basso (Elenco, Livelli) resta sopra la 3D
      var ca = document.getElementById("cartiglio"), rc = ca && ca.offsetHeight ? ca.getBoundingClientRect() : null;
      if (rc && rc.height && rc.top < w.bottom) m.bottom = Math.max(m.bottom, Math.round(w.bottom - rc.top));
      if (cmScheda.hidden) return m;
      var r = cmScheda.getBoundingClientRect();
      if (!r.width || !r.height) return m;
      var lati = { left: r.right - w.left, right: w.right - r.left, top: r.bottom - w.top, bottom: w.bottom - r.top }, meglio = null, libero = -1;
      Object.keys(lati).forEach(function (k) {
        var v = Math.max(0, Math.round(lati[k])), o = k === "left" || k === "right";
        var spazio = (w.width - (o ? v : 0)) * (w.height - (o ? 0 : v));
        if (spazio > libero) { libero = spazio; meglio = k; }
      });
      m[meglio] = Math.max(m[meglio], Math.max(0, Math.round(lati[meglio])));
      return m;
    }
    // con meno di 160 px liberi fra card e 2D (paddingLente: 24 px per lato) il muro finirebbe
    // sotto la card: prima di inquadrare la card si riduce alla striscia (320x640)
    function cacciaStringi() {
      if (cm.compatta || !contenitore) return;
      var w = contenitore.getBoundingClientRect(), m = marginiCaccia();
      if (w.height - m.top - m.bottom - 48 >= 160 && w.width - m.left - m.right - 48 >= 160) return;
      cm.compatta = true; cmRender();
    }
    function mandaCaccia() {
      if (!aperta || !V3().caccia) return;
      if (window.MAPPA_INTRO.attiva) {
        if (!caccia3D.attesa) { caccia3D.attesa = true; window.MAPPA_INTRO.poi(function () { caccia3D.attesa = false; mandaCaccia(); }); }
        return;
      }
      var d = caccia3D.d ? Object.assign({ margini: marginiCaccia, fuori: cmScheda.hidden }, caccia3D.d) : null;
      if (d && caccia3D.inquadra && !d.fuori) { d.inquadra = caccia3D.inquadra; cacciaStringi(); }
      caccia3D.inquadra = null;
      window.Vista3D.caccia(d);
    }
    // cosa: "disegna" (lo stato di cmDisegnaMappa, o null), "in3d" (si gioca in 3D?), "vola" (L.LatLng, zoom della 2D),
    // "inquadra" (L.LatLngBounds), "centro" (-> il centro della 3D, L.LatLng), "area" (entry: la
    // scheda del quartiere in 3D). false: la 3D non c'e', fa la 2D.
    cacciaA3D = function (cosa, a, b) {
      if (cosa === "disegna") { caccia3D.d = a || null; if (!a) caccia3D.inquadra = null; mandaCaccia(); return aperta; }
      if (!aperta || presentazioneOn) return false;
      if (cosa === "in3d") return true;
      if (cosa === "vola") {
        // le tessere della 3D sono da 512 px: uno zoom in meno della Leaflet (vistaDella3D)
        caccia3D.inquadra = { centro: [a.lng, a.lat], zoom: b - 1 };
        mandaCaccia();
        return true;
      }
      if (cosa === "inquadra") {
        if (!a || !a.isValid || !a.isValid()) return true;
        caccia3D.inquadra = { box: [a.getWest(), a.getSouth(), a.getEast(), a.getNorth()] };
        mandaCaccia();
        return true;
      }
      if (cosa === "centro") {
        var m = V3().mappa && window.Vista3D.mappa();
        if (!m) return false;
        var c = m.getCenter();
        return L.latLng(c.lat, c.lng);
      }
      if (cosa === "area") {
        // la scheda del quartiere e' di Quartieri: si lascia ogni lente, come la guida (vola)
        esci15(); esciCicl(); esciTrasp(); esciAcqua(); esciCaldo();
        var s = { tipo: "area", codice: a.feature.properties.codice };
        vola3d(s); elencoSegue(s);
        return true;
      }
      return false;
    };

    // La guida alla mappa (template, costruisciStep3D) racconta la 3D e finisce nei 15 minuti
    // della 2D: muove la 3D da qui, con le stesse strade del tasto, dell'elenco e della x.
    guida3D = {
      // si prova WebGL ora: la guida sceglie fra la sua storia in 3D e il tour della 2D
      disponibile: function () {
        if (gruppoEl.hidden || presentazioneOn) return false;
        if (!webglProvato) {
          webglProvato = true;
          if (!webglDisponibile()) { base2D(true); gruppoEl.hidden = true; return false; }
        }
        return true;
      },
      aperta: function () { return aperta; },
      // dalla 2D apre la 3D gia' li' (una voce di cronologia, come il tasto); in 3D ci vola,
      // se non c'e' gia'
      vola: function (s) {
        if (!aperta) { apri3d(s, true); return; }
        esci15(); esciCicl(); esciTrasp(); esciAcqua(); esciCaldo();   // la guida racconta Quartieri
        var cor = window.Vista3D && window.Vista3D.selezione ? window.Vista3D.selezione() : pendente;
        // la stessa selezione basta, se non si e' nella 3D piatta della caccia (vola3d ne esce)
        if (cor && JSON.stringify(cor) === JSON.stringify(s) && !(V3().stato && window.Vista3D.stato().lente === "caccia")) return;
        vola3d(s); elencoSegue(s);
      },
      // le lenti che la 3D ha (vaiLente della 2D, a 3D aperta): true se la lente resta in 3D
      lente: lenteIn3D,
      // si torna in 2D e poi, a 2D pronta, parte poi()
      torna2D: function (poi) {
        if (!aperta) { poi(); return; }
        dopoChiusura = function () { setTimeout(poi, 0); };
        torna2D();
      }
    };

    // Esc torna in 2D, se non c'e' un drawer, un pannello o un popup aperto da chiudere prima.
    document.addEventListener("keydown", function (ev) {
      if (!aperta || ev.key !== "Escape") return;
      var t = ev.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (sidebar.classList.contains("open") || document.getElementById("about-scrim").classList.contains("open")) return;
      ev.stopPropagation(); ev.preventDefault();
      var pop = contenitore && contenitore.querySelector(".v3d-popup:not([hidden])");
      if (pop) { if (window.Vista3D && window.Vista3D.chiudiPopup) window.Vista3D.chiudiPopup(); else pop.hidden = true; return; }
      // la card della Caccia ai muri sopra la 3D: Esc la chiude, come nella 2D
      if (!cmScheda.hidden) { cmChiudi(); return; }
      // nella 3D piatta della caccia (a card chiusa) Esc torna prima a Quartieri
      if (V3().stato && window.Vista3D.stato().lente === "caccia") { window.Vista3D.lente("quartieri"); return; }
      // nella lente 15 minuti Esc chiude i 15 minuti, come nella 2D: si torna a Quartieri
      if (in15()) { esci15(true); return; }
      // nella lente Ciclabili Esc chiude la scheda (o la via cercata), poi torna a Quartieri
      if (inCicl()) { if (bpSch.tipo) bpChiudiScheda(); else if (bpSch.viaOn) bpSpegni(); else esciCicl(); return; }
      // nella lente Trasporti: il riquadro del mezzo, poi la scheda (quella di prima nella pila, come
      // la 2D), poi il foglio aperto del telefono, poi torna a Quartieri
      if (inTrasp()) {
        if (!vvBoxEl.hidden) vvBoxChiudi(true);
        else if (tp.scheda) tpIndietro();
        else if (mqTelefono.matches && tpGradino() === "aperto") {
          var nelFoglio = tpEl.contains(document.activeElement);
          tpVaiGradino("chiuso"); tpFoglio.prima = "chiuso";
          if (nelFoglio) focalizza(tpManEl);
        }
        else esciTrasp();
        return;
      }
      // nella lente Acqua: la scheda (Vicino a te, se c'era, come la 2D), poi il foglio aperto del
      // telefono, poi torna a Quartieri
      if (inAcqua()) {
        if (aq.scheda) { if (aq.storia.length) aqApriVicino(L.latLng(aq.storia[0].ll[0], aq.storia[0].ll[1]), { dallaPila: true }); else aqChiudiScheda(); }
        else if (mqTelefono.matches && aqGradino() === "aperto") {
          var nelFoglioAq = aqEl.contains(document.activeElement);
          aqVaiGradino("chiuso"); aq.foglio.prima = "chiuso";
          if (nelFoglioAq) focalizza(aqManEl);
        }
        else esciAcqua();
        return;
      }
      // nella lente Caldo: la scheda, poi il foglio aperto del telefono, poi torna a Quartieri
      if (inCaldo()) {
        if (cv.area) cvChiudiScheda();
        else if (mqTelefono.matches && cvGradino() === "aperto") {
          var nelFoglioCv = cvEl.contains(document.activeElement);
          cvAbbassa();
          if (nelFoglioCv) focalizza(cvManEl);
        }
        else esciCaldo();
        return;
      }
      // con una via aperta Esc fa come nella 2D: lascia l'area e la via (come la x)
      if (viaAttiva) { deseleziona3d(); return; }
      torna2D();
    }, true);

    // Avanti/indietro (e i link incollati): una voce #3d apre la 3D, una voce senza la chiude.
    window.addEventListener("hashchange", function () {
      var s = selDaHash();
      if (s && !aperta) apri3d(s, false);
      else if (s && aperta && s.tipo === "via") apriViaDaLink(s.nome);
      else if (s && aperta && s.tipo === "15") entra15(s);
      else if (s && aperta && s.tipo === "ciclabili") entraCicl(s);
      else if (s && aperta && s.tipo === "trasporti") entraTrasp(s);
      else if (s && aperta && s.tipo === "acqua") entraAcqua(s);
      else if (s && aperta && s.tipo === "caldo") entraCaldo(s);
      else if (s && aperta && ((s.tipo === "area" && !entryDi(s.codice)) || (s.tipo === "municipio" && !(s.arabo >= 1 && s.arabo <= 15)))) {
        // hash non valido a 3D aperta: l'URL torna a quello della selezione corrente
        var cor = window.Vista3D && window.Vista3D.selezione && window.Vista3D.selezione();
        scriviHash(cor && cor.tipo ? cor : (pendente && pendente.tipo ? pendente : { tipo: "roma" }));
      }
      // un'area, un municipio o Roma a 3D aperta (un link #3d/<...> incollato, avanti e indietro):
      // la 3D ci va, uscendo dalla lente Ciclabili, Trasporti, Acqua o Caldo (vola3d; nei 15 minuti l'area sposta il punto)
      else if (s && aperta && (s.tipo === "area" || s.tipo === "municipio" || s.tipo === "roma")) {
        var ora3d = window.Vista3D && window.Vista3D.selezione && window.Vista3D.selezione();
        if (lente3d !== "quartieri" || JSON.stringify(ora3d) !== JSON.stringify(s)) vola3d(s);
      }
      else if (!s && aperta) {
        // il tasto 2D (ritornoApplica) o l'indietro del browser fino alla voce lasciata entrando
        var ap = ritornoApplica || (hashIngresso != null && location.pathname + location.search + location.hash === hashIngresso);
        ritornoApplica = false; hashIngresso = null;
        chiudi3d(ap);
      }
    });
    var ponte = null;   // il passaggio dall'intro (avviaSottoIntro, sotto)
    var iniziale = selDaHash();
    if (iniziale) apri3d(iniziale, false);
    // Senza hash si entra in 3D: la 2D e' la mappa dei 15 minuti, ci
    // si arriva col tasto 2D. Un link della 2D (#<codice>, #via=, #15=, #copertura) apre la
    // 2D come prima; ?vista=2d pure.
    else if (!leggiHash() && !/[?&]vista=2d\b/.test(location.search)) {
      carica().catch(function () {});
      if (window.MAPPA_INTRO.attiva && window.MAPPA_INTRO.disegno) avviaSottoIntro();
      else window.MAPPA_INTRO.poi(function () {
        if (!aperta && !leggiHash() && !presentazioneOn) apri3d({ tipo: "roma" }, false, true);
        else if (!aperta) base2D(true);   // si resta in 2D (un link, la presentazione): le tile
      });
    }

    // Con l'intro la 3D nasce sotto il disegno, piatta, nella stessa inquadratura e con lo
    // stesso aspetto (fondo crema, il solo contorno di Roma); al via dell'intro Roma si compone
    // tessera per tessera ("il mosaico", vista-3d.js) e scende alla vista di sempre. Mai la 2D
    // in mezzo. Lo stato del passaggio e' MAPPA_INTRO.ponte ({ stato, allinea, parti, salta }):
    // "attesa" (la 3D si prepara), "pronta" (parti() avvia il mosaico), "partita" (l'intro
    // l'ha avviato), "no" (niente 3D: l'intro si posa sulla 2D come prima). Durante il mosaico
    // la 3D racconta all'intro le tessere a terra (MAPPA_INTRO.conta) e la citta' composta
    // (MAPPA_INTRO.composta); a intro finita quelle chiamate non fanno nulla.
    // Solo dichiarazioni di funzione (e una var senza valore): avviaSottoIntro gira piu' in alto,
    // e l'intro puo' richiamarla subito (disegnato).
    var compostaInviata;
    // inoltro a una funzione dell'intro, solo se l'intro e' ancora in corso e la conosce
    // (con un template piu' vecchio non c'e': niente, senza errori)
    function allIntro(nome, argomenti) {
      var I = window.MAPPA_INTRO;
      if (!I || !I.attiva || typeof I[nome] !== "function") return;
      try { I[nome].apply(I, argomenti); } catch (e) { if (window.console) console.error(e); }
    }
    function contaIntro(atterrate, totali) { allIntro("conta", [atterrate, totali]); }
    // composta una volta sola: dal mosaico, o da fallisci se la 3D si interrompe dopo il via
    function compostaIntro() {
      if (compostaInviata) return;
      compostaInviata = true;
      allIntro("composta", []);
    }
    // la 3D non arriva (o si e' interrotta prima del via): l'intro si posa sulla 2D
    function ponteNo() {
      if (!ponte || (ponte.stato !== "attesa" && ponte.stato !== "pronta")) return;
      ponte.stato = "no";
      if (!aperta) base2D(true);   // l'intro si posa sulla 2D: le tile tornano
      if (window.MAPPA_INTRO.ponteCambiato) window.MAPPA_INTRO.ponteCambiato();
    }
    function avviaSottoIntro() {
      var I = window.MAPPA_INTRO;
      ponte = I.ponte = { stato: "attesa", allinea: null, parti: null, salta: null };
      I.disegnato(function () {
        if (aperta || leggiHash() || presentazioneOn) { ponteNo(); return; }
        apri3d({ tipo: "roma" }, false, true, {
          disegno: function () { return I.attiva && I.disegno ? I.disegno() : null; },
          // gli anelli del tratto dell'intro; senza (template vecchio) la 3D non disegna la linea
          contorno: function () { return typeof I.contorno === "function" ? I.contorno() : null; },
          breve: !!I.breve,
          pronta: function (allinea, parti, salta) {
            if (ponte.stato !== "attesa") return;
            // intro saltata (MAPPA_INTRO.saltata, anche se sta ancora svanendo): Roma subito e senza
            // animazione; intro uscita da se' perche' la 3D tardava: il mosaico nella versione breve
            if (I.saltata) { ponte.stato = "partita"; parti(true); salta(); return; }
            if (!I.attiva) { ponte.stato = "partita"; parti(true); return; }
            ponte.allinea = allinea; ponte.parti = parti; ponte.salta = salta; ponte.stato = "pronta";
            if (I.ponteCambiato) I.ponteCambiato();
          },
          conta: contaIntro,
          composta: compostaIntro
        });
        // senza WebGL vero apri3d non apre: si resta in 2D, l'intro si posa li'
        if (!aperta) { ponteNo(); return; }
        // Il fondo della 3D resta il crema dell'intro finche' la mappa non disegna (il beige di
        // #vista-3d tornava sotto l'interfaccia). Se l'intro esce prima che la 3D sia pronta,
        // "Preparo la vista 3D…" come all'apertura dal tasto (data-attesa, aggancio.css), finche'
        // la 3D resta a "carico"; poi il mosaico breve.
        if (contenitore) contenitore.style.background = "var(--bg)";
        I.poi(function () {
          if (aperta && contenitore && ponte && ponte.stato === "attesa") contenitore.setAttribute("data-attesa", "");
        });
      });
    }
  })();
