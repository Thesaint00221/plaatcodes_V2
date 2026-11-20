// ============================================
// bewerken.js
// Titel, opmerking en foto's van een bestaande case aanpassen.
// Rechten: dezelfde regel als verwijderen (eigenaar of beheerder).
// ============================================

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

    inhoud.dataset.oorspronkelijkeInhoud = inhoud.innerHTML;

    const fotoHtml = isLeverancier
        ? (item.fotos || []).map((pad,index) => `
            <div class="bewerkFotoItem" data-pad="${escapeHtml(pad)}" style="display:inline-flex;flex-direction:column;gap:5px;margin:5px;">
                <img src="${haalOpenbareUrl(pad)}" alt="Foto ${index+1}" style="width:120px;height:90px;object-fit:contain;border:1px solid #ddd;border-radius:5px;">
                <button type="button" class="bewerkFotoVerwijder secundaireKnop">Foto verwijderen</button>
            </div>`).join("")
        : ["foto","overzicht_foto"].map((veld,index) => {
            const pad = item[veld];
            const label = index === 0 ? "Detailfoto" : "Overzichtsfoto";
            return `
                <div class="bewerkFotoSlot" data-veld="${veld}" data-pad="${escapeHtml(pad || "")}" style="margin:8px 0;padding:8px;border:1px solid #ddd;border-radius:6px;">
                    <strong>${label}</strong>
                    ${pad ? `<div><img src="${haalOpenbareUrl(pad)}" alt="${label}" style="width:120px;height:90px;object-fit:contain;margin:5px 0;"></div>` : "<p>Geen foto aanwezig.</p>"}
                    <label>Foto kiezen / vervangen <input type="file" class="bewerkFotoBestand" accept="image/*"></label>
                    ${pad ? '<button type="button" class="bewerkFotoVerwijder secundaireKnop">Foto verwijderen</button>' : ""}
                </div>`;
        }).join("");

    inhoud.innerHTML = `
        <div class="uploadVeld">
            <label for="bewerkTitel-${escapeHtml(id)}">Titel</label>
            <input id="bewerkTitel-${escapeHtml(id)}" type="text" maxlength="80" value="${escapeHtml(titelOud || "")}">
        </div>
        <div class="uploadVeld">
            <label for="bewerkOpmerking-${escapeHtml(id)}">Opmerking</label>
            <textarea id="bewerkOpmerking-${escapeHtml(id)}" rows="4">${escapeHtml(opmerkingOud)}</textarea>
        </div>
        <div class="uploadVeld">
            <strong>Foto's aanpassen</strong>
            <div id="bewerkFotos-${escapeHtml(id)}" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">${fotoHtml}</div>
            ${isLeverancier ? `
                <label style="margin-top:10px;">Foto's toevoegen (max. 5 in totaal)
                    <input type="file" id="bewerkNieuweFotos-${escapeHtml(id)}" accept="image/*" multiple>
                </label>
            ` : ""}
        </div>
        <button type="button" class="bewerkOpslaan" data-case-id="${escapeHtml(id)}">${icoon("vink")} Opslaan</button>
        <button type="button" class="bewerkAnnuleren" data-case-id="${escapeHtml(id)}">Annuleren</button>
    `;

    inhoud.querySelectorAll(".bewerkFotoVerwijder").forEach(btn => {
        btn.addEventListener("click", () => {
            const itemFoto = btn.closest(".bewerkFotoItem, .bewerkFotoSlot");
            if(!itemFoto) return;
            if(itemFoto.dataset.pad) itemFoto.dataset.verwijderen = "true";
            if(itemFoto.dataset.veld) itemFoto.dataset.verwijderen = "true";
            itemFoto.style.opacity = "0.4";
            btn.textContent = "Wordt verwijderd (klik Opslaan)";
            btn.disabled = true;
        });
    });

    inhoud.querySelector(".bewerkOpslaan")?.addEventListener("click", async e => {
        await slaBewerkingOp(id, e.currentTarget);
    });
    inhoud.querySelector(".bewerkAnnuleren")?.addEventListener("click", e => {
        annuleerBewerking(id, e.currentTarget);
    });
}

function annuleerBewerking(id, knop){
    const inhoud = knop.closest(".caseKaart")?.querySelector(".caseKaartInhoud");
    if(inhoud?.dataset.oorspronkelijkeInhoud){
        inhoud.innerHTML = inhoud.dataset.oorspronkelijkeInhoud;
    }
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

            const input = document.getElementById(`bewerkNieuweFotos-${id}`);
            const bestanden = Array.from(input?.files || []);
            if(fotos.length + bestanden.length > 5){
                throw new Error("Maximaal 5 foto's in totaal. Verwijder eerst foto's of kies minder nieuwe.");
            }

            for(let i=0;i<bestanden.length;i++){
                knop.innerHTML = `⏳ Foto ${i+1}/${bestanden.length} uploaden...`;
                const foto = await verkleinFoto(bestanden[i]);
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

        // Verwijder oude foto's pas nadat database-update succesvol is.
        if(teVerwijderen.length){
            const {error:removeError} = await opslag.remove(teVerwijderen.filter(Boolean));
            if(removeError) console.warn("Oude foto('s) konden niet verwijderd worden:",removeError);
        }

        await toonFotos(window.geselecteerdePlaat);
    }catch(error){
        // Als opslaan niet lukt, ruim alleen de zojuist geüploade bestanden op.
        if(!databaseOpgeslagen && nieuweUploads.length){
            await opslag.remove(nieuweUploads);
        }
        console.error("Bewerking opslaan mislukt:",error);
        alert(error.message || "Opslaan mislukt. Probeer het later opnieuw.");
        knop.disabled = false;
        knop.innerHTML = origineleKnopTekst;
    }
}
