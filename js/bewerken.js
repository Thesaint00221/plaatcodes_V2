// ============================================
// bewerken.js
// Titel, opmerking en foto's van een bestaande case aanpassen.
// ============================================

const BEWERK_MAX_FOTOS = 20;
let bewerkNieuweBestanden = [];

function bewerkCase(id, knop){
    const item = window.laatstGeladenCases?.[id];
    if(!item){
        alert("Kon de case-gegevens niet vinden.");
        return;
    }

    const kaart = knop.closest(".caseKaart");
    const inhoud = kaart?.querySelector(".caseKaartInhoud");
    if(!inhoud) return;

    const [titelOud, ...restOud] = (item.omschrijving || "").split("\n");
    const opmerkingOud = restOud.join("\n");
    const isLeverancier = item.type === "leverancier";
    bewerkNieuweBestanden = [];

    inhoud.dataset.oorspronkelijkeInhoud = inhoud.innerHTML;

    const fotoHtml = isLeverancier
        ? (item.fotos || []).map((pad,index) => `
            <div class="bewerkFotoItem" data-pad="${escapeHtml(pad)}">
                <img src="${haalOpenbareUrl(pad)}" alt="Foto ${index+1}" loading="lazy">
                <span>Foto ${index+1}</span>
                <button type="button" class="bewerkFotoVerwijder secundaireKnop">Verwijderen</button>
            </div>`).join("")
        : ["foto","overzicht_foto"].map((veld,index) => {
            const pad = item[veld];
            const label = index === 0 ? "Detailfoto" : "Overzichtsfoto";
            return `
                <div class="bewerkFotoSlot" data-veld="${veld}" data-pad="${escapeHtml(pad || "")}">
                    <strong>${label}</strong>
                    ${pad ? `<img src="${haalOpenbareUrl(pad)}" alt="${label}" loading="lazy">` : "<p>Geen foto aanwezig.</p>"}
                    <label class="bewerkBestandLabel">Foto kiezen / vervangen
                        <input type="file" class="bewerkFotoBestand" accept="image/*">
                    </label>
                    ${pad ? '<button type="button" class="bewerkFotoVerwijder secundaireKnop">Verwijderen</button>' : ""}
                </div>`;
        }).join("");

    inhoud.innerHTML = `
        <div class="bewerkFormulier">
            <div class="uploadVeld">
                <label for="bewerkTitel-${escapeHtml(id)}">Titel</label>
                <input id="bewerkTitel-${escapeHtml(id)}" type="text" maxlength="80" value="${escapeHtml(titelOud || "")}">
            </div>
            <div class="uploadVeld">
                <label for="bewerkOpmerking-${escapeHtml(id)}">Opmerking</label>
                <textarea id="bewerkOpmerking-${escapeHtml(id)}" rows="4">${escapeHtml(opmerkingOud)}</textarea>
            </div>
            <section class="bewerkFotoSectie">
                <div class="bewerkSectieKop">
                    <div><h4>Foto's beheren</h4><p>Verwijder bestaande foto's of voeg nieuwe toe.</p></div>
                    ${isLeverancier ? `<span class="bewerkFotoTeller" id="bewerkFotoTeller-${escapeHtml(id)}"></span>` : ""}
                </div>
                <div id="bewerkFotos-${escapeHtml(id)}" class="bewerkFotoRaster">${fotoHtml}</div>
                ${isLeverancier ? `
                    <label class="bewerkFotoToevoegen" for="bewerkNieuweFotos-${escapeHtml(id)}">
                        <span class="bewerkFotoPlus">＋</span>
                        <span><strong>Foto's toevoegen</strong><small>Selecteer meerdere foto's. Je kunt dit herhalen tot maximaal 20 foto's.</small></span>
                        <input type="file" id="bewerkNieuweFotos-${escapeHtml(id)}" accept="image/*" multiple>
                    </label>
                    <div id="bewerkNieuweFotoVoorbeelden-${escapeHtml(id)}" class="bewerkFotoRaster"></div>
                ` : ""}
            </section>
            <div class="bewerkFormActies">
                <button type="button" class="bewerkOpslaan primary" data-case-id="${escapeHtml(id)}">${icoon("vink")} Opslaan</button>
                <button type="button" class="bewerkAnnuleren secundaireKnop" data-case-id="${escapeHtml(id)}">Annuleren</button>
            </div>
        </div>
    `;

    inhoud.querySelectorAll(".bewerkFotoVerwijder").forEach(btn => {
        btn.addEventListener("click", () => {
            const fotoItem = btn.closest(".bewerkFotoItem, .bewerkFotoSlot");
            if(!fotoItem) return;
            fotoItem.dataset.verwijderen = "true";
            fotoItem.classList.add("wordtVerwijderd");
            btn.textContent = "Wordt verwijderd";
            btn.disabled = true;
            if(isLeverancier) werkBewerkFotoTellerBij(id);
        });
    });

    if(isLeverancier){
        const input = document.getElementById(`bewerkNieuweFotos-${id}`);
        input?.addEventListener("change", () => {
            const bestaandeNaVerwijderen = [...inhoud.querySelectorAll(".bewerkFotoItem")]
                .filter(el => el.dataset.verwijderen !== "true").length;
            const resterend = BEWERK_MAX_FOTOS - bestaandeNaVerwijderen - bewerkNieuweBestanden.length;
            const gekozen = Array.from(input.files || []);
            if(gekozen.length > resterend){
                alert(`Je kunt maximaal ${BEWERK_MAX_FOTOS} foto's in totaal bewaren. Er is nog plaats voor ${Math.max(0,resterend)} foto('s).`);
            }
            bewerkNieuweBestanden.push(...gekozen.slice(0, Math.max(0,resterend)));
            input.value = "";
            toonBewerkNieuweFotoVoorbeelden(id);
            werkBewerkFotoTellerBij(id);
        });
        werkBewerkFotoTellerBij(id);
    }

    inhoud.querySelector(".bewerkOpslaan")?.addEventListener("click", async e => {
        await slaBewerkingOp(id, e.currentTarget);
    });
    inhoud.querySelector(".bewerkAnnuleren")?.addEventListener("click", e => {
        annuleerBewerking(id, e.currentTarget);
    });
}

function werkBewerkFotoTellerBij(id){
    const teller = document.getElementById(`bewerkFotoTeller-${id}`);
    const inhoud = document.getElementById(`bewerkFotos-${id}`);
    if(!teller || !inhoud) return;
    const bestaand = [...inhoud.querySelectorAll(".bewerkFotoItem")].filter(el => el.dataset.verwijderen !== "true").length;
    teller.textContent = `${bestaand + bewerkNieuweBestanden.length} / ${BEWERK_MAX_FOTOS} foto's`;
}

function toonBewerkNieuweFotoVoorbeelden(id){
    const container = document.getElementById(`bewerkNieuweFotoVoorbeelden-${id}`);
    if(!container) return;
    container.querySelectorAll("img").forEach(img => URL.revokeObjectURL(img.src));
    container.innerHTML = "";
    bewerkNieuweBestanden.forEach((bestand,index) => {
        const kaart = document.createElement("div");
        kaart.className = "bewerkFotoItem bewerkNieuweFotoItem";
        const img = document.createElement("img");
        img.src = URL.createObjectURL(bestand);
        img.alt = bestand.name;
        const naam = document.createElement("span");
        naam.textContent = bestand.name;
        const verwijder = document.createElement("button");
        verwijder.type = "button";
        verwijder.className = "secundaireKnop";
        verwijder.textContent = "Niet toevoegen";
        verwijder.addEventListener("click", () => {
            bewerkNieuweBestanden.splice(index,1);
            toonBewerkNieuweFotoVoorbeelden(id);
            werkBewerkFotoTellerBij(id);
        });
        kaart.append(img,naam,verwijder);
        container.appendChild(kaart);
    });
}

function annuleerBewerking(id, knop){
    const inhoud = knop.closest(".caseKaart")?.querySelector(".caseKaartInhoud");
    if(inhoud?.dataset.oorspronkelijkeInhoud){
        inhoud.querySelectorAll("#bewerkNieuweFotoVoorbeelden img").forEach(img => URL.revokeObjectURL(img.src));
        inhoud.innerHTML = inhoud.dataset.oorspronkelijkeInhoud;
    }
    bewerkNieuweBestanden = [];
}

async function slaBewerkingOp(id, knop){
    const item = window.laatstGeladenCases?.[id];
    const titelVeld = document.getElementById(`bewerkTitel-${id}`);
    const opmerkingVeld = document.getElementById(`bewerkOpmerking-${id}`);
    const fotoContainer = document.getElementById(`bewerkFotos-${id}`);

    if(!item || !titelVeld || !opmerkingVeld || !fotoContainer){
        alert("Kon de invoervelden niet vinden.");
        return;
    }

    const titel = titelVeld.value.trim() || "Geen titel";
    const opmerking = opmerkingVeld.value.trim() || "Geen opmerking";
    const origineleKnopTekst = knop.innerHTML;
    knop.disabled = true;
    knop.innerHTML = "⏳ Bezig met opslaan...";

    const nieuweUploads = [];
    const teVerwijderen = [];
    const opslag = supabaseClient.storage.from("plaatfotos");
    const code = window.geselecteerdePlaat?.code || "case";
    let databaseOpgeslagen = false;

    try{
        let updateFotos = {};

        if(item.type === "leverancier"){
            let fotos = (item.fotos || []).filter(pad => {
                const element = [...fotoContainer.querySelectorAll(".bewerkFotoItem")].find(el => el.dataset.pad === pad);
                if(element?.dataset.verwijderen === "true"){
                    teVerwijderen.push(haalOpslagPad(pad));
                    return false;
                }
                return true;
            });

            if(fotos.length + bewerkNieuweBestanden.length > BEWERK_MAX_FOTOS){
                throw new Error(`Maximaal ${BEWERK_MAX_FOTOS} foto's in totaal. Verwijder eerst foto's of kies minder nieuwe.`);
            }

            for(let i=0;i<bewerkNieuweBestanden.length;i++){
                knop.innerHTML = `⏳ Foto ${i+1}/${bewerkNieuweBestanden.length} uploaden...`;
                const foto = await verkleinFoto(bewerkNieuweBestanden[i]);
                const pad = `${code}/${Date.now()}_bewerken_${i}_${foto.name}`;
                const {error} = await opslag.upload(pad, foto);
                if(error) throw error;
                nieuweUploads.push(pad);
                fotos.push(pad);
            }
            updateFotos = {fotos};
        }else{
            const slots = [...fotoContainer.querySelectorAll(".bewerkFotoSlot")];
            const fotoVelden = {};
            for(const slot of slots){
                const veld = slot.dataset.veld;
                const oudPad = slot.dataset.pad || null;
                const verwijderd = slot.dataset.verwijderen === "true";
                const bestand = slot.querySelector(".bewerkFotoBestand")?.files?.[0] || null;

                if(verwijderd){
                    if(oudPad) teVerwijderen.push(haalOpslagPad(oudPad));
                    fotoVelden[veld] = null;
                }else if(bestand){
                    knop.innerHTML = "⏳ Foto uploaden...";
                    const foto = await verkleinFoto(bestand);
                    const pad = `${code}/${Date.now()}_bewerken_${veld}_${foto.name}`;
                    const {error} = await opslag.upload(pad, foto);
                    if(error) throw error;
                    nieuweUploads.push(pad);
                    if(oudPad) teVerwijderen.push(haalOpslagPad(oudPad));
                    fotoVelden[veld] = pad;
                }else{
                    fotoVelden[veld] = oudPad;
                }
            }
            updateFotos = fotoVelden;
        }

        knop.innerHTML = "⏳ Gegevens opslaan...";
        const {error} = await supabaseClient.from("eigen_data").update({
            omschrijving: `${titel}\n${opmerking}`,
            ...updateFotos,
            rapport_verouderd: Boolean(item.rapport_url)
        }).eq("id",id);

        if(error) throw error;
        databaseOpgeslagen = true;

        if(teVerwijderen.length){
            const {error:removeError} = await opslag.remove(teVerwijderen.filter(Boolean));
            if(removeError) console.warn("Oude foto('s) konden niet verwijderd worden:",removeError);
        }

        bewerkNieuweBestanden = [];
        await toonFotos(window.geselecteerdePlaat);
    }catch(error){
        if(!databaseOpgeslagen && nieuweUploads.length){
            await opslag.remove(nieuweUploads);
        }
        console.error("Bewerking opslaan mislukt:",error);
        alert(error.message || "Opslaan mislukt. Probeer het later opnieuw.");
        knop.disabled = false;
        knop.innerHTML = origineleKnopTekst;
    }
}
