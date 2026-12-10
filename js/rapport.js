// ============================================
// rapport.js
// PDF-rapporten voor productie- en leverancierscases
// jsPDF + pdf-lib worden pas geladen bij het eerste gebruik
// (niet standaard meegeladen op elke pagina)
// ============================================

let jsPdfGeladen = null;
let pdfLibGeladen = null;

function laadScript(src){
    return new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Kon script niet laden: ${src}`));
        document.head.appendChild(script);
    });
}

function laadJsPdf(){

    if(jsPdfGeladen){
        return jsPdfGeladen;
    }

    jsPdfGeladen = window.jspdf
        ? Promise.resolve(window.jspdf)
        : laadScript("https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js")
            .then(() => window.jspdf);

    return jsPdfGeladen;

}

// pdf-lib wordt enkel gebruikt om de bon-PDF als extra pagina's achteraan
// het rapport te plakken (echte samenvoeging, geen los linkje meer).
function laadPdfLib(){

    if(pdfLibGeladen){
        return pdfLibGeladen;
    }

    pdfLibGeladen = window.PDFLib
        ? Promise.resolve(window.PDFLib)
        : laadScript("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js")
            .then(() => window.PDFLib);

    return pdfLibGeladen;

}

// Probeert een foto als data-URL op te halen om in te bedden in de PDF.
// Lukt dit niet (bv. CORS-beperking op de storage-bucket), dan wordt de
// foto overgeslagen en komt enkel de link in het rapport te staan --
// zo blijft het rapport hoe dan ook bruikbaar.
async function fotoAlsDataUrl(url){

    try{

        const response = await fetch(url);
        const blob = await response.blob();

        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });

    }catch(error){

        console.error("Foto laden voor rapport mislukt:", url, error);
        return null;

    }

}

// Haalt de bon-PDF als ruwe bytes op, nodig om ze in het rapport te
// plakken. Lukt dit niet (CORS, bestand weg, ...), dan geven we null
// terug en valt het rapport terug op een klikbare link naar de bon.
async function bonAlsBytes(url){

    try{

        const response = await fetch(url);

        if(!response.ok){
            throw new Error(`HTTP ${response.status}`);
        }

        return await response.arrayBuffer();

    }catch(error){

        console.error("Leveranciersbon ophalen voor rapport mislukt:", url, error);
        return null;

    }

}

// Haalt de natuurlijke afmetingen van een data-URL op, nodig om foto's
// verhoudingsgetrouw in een vast rastervakje te passen.
/** Verkleint foto's voor een mailvriendelijke PDF. */
async function comprimeerFotoVoorPdf(dataUrl,maxPixels=1600,kwaliteit=0.72){
    const img=new Image();
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=dataUrl;});
    const schaal=Math.min(1,maxPixels/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.naturalWidth*schaal));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*schaal));
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL("image/jpeg",kwaliteit);
}

function laadAfbeeldingAfmetingen(dataUrl){
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({breedte: img.naturalWidth, hoogte: img.naturalHeight});
        img.onerror = () => reject(new Error("Afbeelding kon niet gelezen worden."));
        img.src = dataUrl;
    });
}

async function downloadBestaandRapport(pad, naam, knop){
    try{
        if(knop) knop.disabled = true;
        const url = haalOpenbareUrl(pad);
        const response = await fetch(url);
        if(!response.ok) throw new Error("Rapport niet gevonden");
        const blob = await response.blob();
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = naam;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }catch(error){
        console.error("Bestaand rapport downloaden mislukt:", error);
        alert("Het opgeslagen rapport kon niet worden gedownload.");
    }finally{
        if(knop) knop.disabled = false;
    }
}

function rapportOpslagPad(pad){
    if(!pad) return null;
    if(pad.startsWith("http")){
        const marker = "/plaatfotos/";
        const positie = pad.indexOf(marker);
        return positie !== -1 ? pad.substring(positie + marker.length) : null;
    }
    return pad;
}

async function slaCaseRapportOp(caseId, bytes, bestandsnaam, type, oudRapportPad){
    const map = type === "leverancier" ? "leveranciersklachten" : "productie";
    const pad = `rapporten/${map}/${caseId}.pdf`;
    const blob = new Blob([bytes], {type:"application/pdf"});

    // Hetzelfde opslagpad wordt overschreven; het oude rapport blijft bestaan
    // tot de nieuwe upload én de databankupdate succesvol zijn.
    const upload = await supabaseClient.storage.from("plaatfotos").upload(pad, blob, {
        upsert:true,
        contentType:"application/pdf"
    });
    if(upload.error) throw upload.error;

    const {data:userData} = await supabaseClient.auth.getUser();
    const gebruiker = userData.user?.email || "onbekend";

    const {error} = await supabaseClient
        .from("eigen_data")
        .update({
            rapport_url: pad,
            rapport_verouderd: false,
            rapport_aangemaakt_door: gebruiker,
            rapport_aangemaakt_op: new Date().toISOString()
        })
        .eq("id", caseId);

    if(error) throw error;

    // Verwijder een eventueel oud bestand op een afwijkend opslagpad pas
    // nadat de databank naar het nieuwe rapport verwijst.
    const oudPad = rapportOpslagPad(oudRapportPad);
    if(oudPad && oudPad !== pad){
        const {error:verwijderFout} = await supabaseClient
            .storage.from("plaatfotos").remove([oudPad]);
        if(verwijderFout){
            console.warn("Oud rapport kon niet worden opgeruimd:", verwijderFout);
        }
    }

    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = bestandsnaam;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
}

async function genereerKlachtenRapport(caseId, knop){

    const item = window.laatstGeladenCases?.[caseId];
    const plaat = window.geselecteerdePlaat;

    if(!item || !plaat){
        alert("Kon de case-gegevens niet vinden.");
        return;
    }

    const oorspronkelijkeTekst = knop ? knop.innerHTML : "";

    if(knop){
        knop.disabled = true;
        knop.innerHTML = "⏳ Rapport maken...";
    }

    try{

        const isLeverancier = item.type === "leverancier";
        const bonUrl = isLeverancier && item.leveranciersbon_url
            ? haalOpenbareUrl(item.leveranciersbon_url)
            : null;

        let bonBytes = null;

        if(bonUrl){
            if(knop){
                knop.innerHTML = "⏳ Bon ophalen...";
            }
            bonBytes = await bonAlsBytes(bonUrl);
        }

        if(knop){
            knop.innerHTML = "⏳ Rapport maken...";
        }

        const {jsPDF} = await laadJsPdf();
        const doc = new jsPDF();

        const marge = 15;
        let y = marge;
        const paginaHoogte = doc.internal.pageSize.getHeight();
        const paginaBreedte = doc.internal.pageSize.getWidth();

        const nieuwePaginaIndienNodig = (hoogteNodig) => {
            if(y + hoogteNodig > paginaHoogte - marge){
                doc.addPage();
                y = marge;
            }
        };

        const logoDataUrl = await fotoAlsDataUrl("images/logo-detremmerie.png");

        if(logoDataUrl){
            const logoBreedte = 40;
            const logoHoogte = logoBreedte * (424 / 1494);
            doc.addImage(logoDataUrl, "PNG", marge, y, logoBreedte, logoHoogte);
            y += logoHoogte + 10;
        }

        doc.setFontSize(18);
        doc.text(isLeverancier ? "Rapport leveranciersklacht" : "Rapport fout in productie", marge, y);
        y += 10;

        doc.setFontSize(10);
        doc.setTextColor(100);
        doc.text(`Gegenereerd op ${new Date().toLocaleDateString("nl-BE")}`, marge, y);
        y += 10;
        doc.setTextColor(0);

        doc.setFontSize(12);

        const info = [
            ["Plaat", plaat.naam],
            ["Referentie", plaat.info?.Referentie || "-"],
            ...(isLeverancier ? [["Leverancier", plaat.leverancier]] : []),
            ["Kleurnummer", plaat.info?.Kleurnummer || "-"],
            ["Kleur", plaat.info?.Kleur || "-"],
            ["Datum case", item.datum ? new Date(item.datum).toLocaleDateString("nl-BE") : "-"],
            ["Toegevoegd door", gebruikersNaam(item.toegevoegd_door)]
        ];

        info.forEach(([label, waarde]) => {
            nieuwePaginaIndienNodig(7);
            doc.setFont(undefined, "bold");
            doc.text(`${label}:`, marge, y);
            doc.setFont(undefined, "normal");
            doc.text(String(waarde), marge + 45, y);
            y += 7;
        });

        y += 3;

        const [titel, ...beschrijvingRegels] = (item.omschrijving || "").split("\n");

        nieuwePaginaIndienNodig(10);
        doc.setFont(undefined, "bold");
        doc.text("Titel:", marge, y);
        doc.setFont(undefined, "normal");
        doc.text(titel || "-", marge + 45, y);
        y += 7;

        const beschrijving = beschrijvingRegels.join(" ").trim();

        if(beschrijving){

            nieuwePaginaIndienNodig(10);
            doc.setFont(undefined, "bold");
            doc.text("Opmerking:", marge, y);
            y += 6;
            doc.setFont(undefined, "normal");

            const regels = doc.splitTextToSize(beschrijving, paginaBreedte - marge * 2);

            regels.forEach(regel => {
                nieuwePaginaIndienNodig(6);
                doc.text(regel, marge, y);
                y += 6;
            });

        }

        y += 5;

        if(bonUrl){

            nieuwePaginaIndienNodig(10);
            doc.setFont(undefined, "bold");
            doc.text("Leveranciersbon:", marge, y);
            doc.setFont(undefined, "normal");

            if(bonBytes){
                doc.text("zie bijlage (laatste pagina's van dit document)", marge + 45, y);
            }else{
                doc.textWithLink("Bekijk de bon online", marge + 45, y, {url: bonUrl});
            }

            y += 10;

        }

        const fotoPaden = isLeverancier
            ? (item.fotos || [])
            : [item.foto, item.overzicht_foto].filter(Boolean);
        const fotoUrls = fotoPaden
            .map(pad => haalOpenbareUrl(pad))
            .filter(Boolean);

        if(fotoUrls.length){

            // Foto's op aparte A4-pagina's: maximaal 3 per blad.
            doc.addPage();
            y = marge;
            doc.setFont(undefined,"bold");
            doc.text("Foto's",marge,y);
            y += 9;
            doc.setFont(undefined,"normal");

            const fotoBreedte = paginaBreedte - marge * 2;
            const fotoHoogte = 78;
            const tussenruimte = 5;

            for(let i=0;i<fotoUrls.length;i++){
                if(i>0 && i%3===0){
                    doc.addPage();
                    y=marge;
                    doc.setFont(undefined,"bold");
                    doc.text("Foto's (vervolg)",marge,y);
                    y+=9;
                    doc.setFont(undefined,"normal");
                }

                const x=marge;
                doc.setDrawColor(219,227,236);
                doc.rect(x,y,fotoBreedte,fotoHoogte);
                const dataUrl=await fotoAlsDataUrl(fotoUrls[i]);

                if(dataUrl){
                    try{
                        const klein=await comprimeerFotoVoorPdf(dataUrl);
                        const {breedte,hoogte}=await laadAfbeeldingAfmetingen(klein);
                        const schaal=Math.min(fotoBreedte/breedte,fotoHoogte/hoogte);
                        const w=breedte*schaal;
                        const h=hoogte*schaal;
                        doc.addImage(klein,"JPEG",x+(fotoBreedte-w)/2,y+(fotoHoogte-h)/2,w,h,undefined,"FAST");
                    }catch(fout){
                        console.error("Foto comprimeren/invoegen mislukt:",fout);
                        doc.textWithLink("Foto niet beschikbaar - bekijk online",x+3,y+fotoHoogte/2,{url:fotoUrls[i]});
                    }
                }else{
                    doc.textWithLink("Foto niet beschikbaar - bekijk online",x+3,y+fotoHoogte/2,{url:fotoUrls[i]});
                }
                y+=fotoHoogte+tussenruimte;
            }
        }

        const bestandsnaam = isLeverancier
            ? `Rapport-leveranciersklacht_${plaat.code}.pdf`
            : `Rapport-productiefout_${plaat.code}.pdf`;
        let eindBytes = doc.output("arraybuffer");

        if(bonBytes){
            if(knop) knop.innerHTML = "⏳ Bon samenvoegen...";
            try{
                const PDFLib = await laadPdfLib();
                const samengevoegd = await PDFLib.PDFDocument.create();
                const reportDoc = await PDFLib.PDFDocument.load(eindBytes);
                const reportPaginas = await samengevoegd.copyPages(reportDoc, reportDoc.getPageIndices());
                reportPaginas.forEach(pagina => samengevoegd.addPage(pagina));

                const bonDoc = await PDFLib.PDFDocument.load(bonBytes);
                const bonPaginas = await samengevoegd.copyPages(bonDoc, bonDoc.getPageIndices());
                bonPaginas.forEach(pagina => samengevoegd.addPage(pagina));
                eindBytes = await samengevoegd.save();
            }catch(samenvoegFout){
                console.error("Bon samenvoegen mislukt:", samenvoegFout);
            }
        }

        if(knop) knop.innerHTML = "⏳ Rapport opslaan...";
        await slaCaseRapportOp(caseId, eindBytes, bestandsnaam, item.type, item.rapport_url);
        await toonFotos(plaat); // Vernieuw de status en knoppen na het opslaan van het nieuwe rapport.

    }catch(fout){

        console.error(fout);
        alert("Rapport maken is mislukt. Probeer het opnieuw.");

    }finally{

        if(knop){
            knop.disabled = false;
            knop.innerHTML = oorspronkelijkeTekst;
        }

    }

}
