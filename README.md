# Bugnai — VR žaidimas

WebXR VR žaidimas, kuriamas su Next.js ir Three.js. Pagrindinė VR scena ir žaidimo logika yra `app/vr-shooter.tsx`.

## Stabilus veikiantis atskaitos taškas

**STABILI VERSIJA — PATVIRTINTA 2026-12-28**

Projektas sėkmingai paleidžiamas ir veikia lokaliame Mac kompiuteryje.

- **Repozitorija:** https://github.com/mrbalciunas-png/bugnai
- **Šaka:** `main`
- **Stabilus commit:** `35a42c76ddc23f7e28442b5d5515c2293468c5b8`
- **Pagrindinis failas:** `app/vr-shooter.tsx`
- **Lokali HTTPS prieiga:** https://192.168.0.191:3000/
- **Aplinka:** macOS, Node.js `v22.24.0`, Next.js `16.5.3`, Turbopack.

Šis commit yra žinoma veikianti bazinė versija. Jei nauji pakeitimai sugadins projektą, galima grįžti prie šio commit.

### Kaip atkurti stabilią versiją

```bash
git checkout 35a42c76ddc23f7e28442b5d5515c2293468c5b8
```

Norint grįžti prie naujausios `main` šakos:

```bash
git switch main
git pull origin main
```

## Paleidimas lokaliai

```bash
pnpm dev
```

Atidaryti naršyklėje: https://192.168.0.191:3000/

Meta Quest Browser turi jungtis per HTTPS, kad WebXR galėtų veikti. Jei naudojamas kitas kompiuteris ar tinklas, vietinį IP adresą reikia pakeisti.

## Svarbios techninės pastabos

- VR paleidimas naudoja WebXR.
- Three.js XR reference space nustatytas į `local-floor`.
- Kambario scena sukuriama paleidžiant VR.
- `cabinetMat` medžiaga deklaruojama prieš pirmą panaudojimą.
- `renderer.setSize()` nekviečiamas, kol XR sesija aktyvi.

**Darbo taisyklė:** stabilią versiją keisti po vieną dalyką. Po kiekvieno pakeitimo patikrinti lokaliai ir Meta Quest Browser. Jei neveikia — grįžti prie aukščiau nurodyto stabilaus commit.
