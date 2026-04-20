# melodiq 🎵

Self-hosted music player z wyszukiwaniem YouTube, streamowaniem i pobieraniem do Navidrome — w jednym UI.

## Wymagania
- Docker + Docker Compose
- Działający Navidrome z folderem muzyki

---

## Szybki start

### 1. Sklonuj / wypakuj projekt
```bash
git clone ... && cd melodiq
# lub po prostu wypakuj archiwum
```

### 2. Skonfiguruj
Edytuj `docker-compose.yml`:

```yaml
environment:
  - VITE_API_URL=http://TWOJE_IP_SERWERA:8001   # <- zmień to
volumes:
  - /ścieżka/do/muzyki/navidrome:/music          # <- zmień to
```

> `MUSIC_PATH` to ten sam folder który ma Navidrome jako bibliotekę muzyki.

### 3. Uruchom
```bash
docker-compose up -d --build
```

### 4. Otwórz
- **Frontend**: http://TWOJE_IP:3000
- **API docs**: http://TWOJE_IP:8001/docs

---

## Jak to działa

```
[Wyszukujesz]     → yt-dlp search → lista wyników z okładkami
[Klikasz Play]    → backend streamuje audio z YouTube na żywo
[Klikasz ↓]       → yt-dlp pobiera MP3 → zapisuje do folderu Navidrome
                    → Navidrome automatycznie widzi nową piosenkę
```

## PWA (aplikacja mobilna)

Na telefonie:
1. Otwórz http://TWOJE_IP:3000 w przeglądarce
2. Chrome/Safari → "Dodaj do ekranu głównego"
3. Masz aplikację mobilną bez App Store

---

## Integracja z Navidrome

Po pobraniu piosenek:
1. Navidrome **automatycznie** wykryje nowe pliki (domyślnie co minutę)
2. Pliki mają embedded metadata i okładki (dzięki `--embed-thumbnail --add-metadata`)
3. Możesz też wymusić rescan w Navidrome: Settings → Scan Library

---

## Zmienne środowiskowe

| Zmienna | Domyślna | Opis |
|---|---|---|
| `MUSIC_DIR` | `/music` | Folder muzyki (Navidrome library) |
| `CACHE_DIR` | `/tmp/musicdl_cache` | Cache tymczasowy |
| `VITE_API_URL` | `http://localhost:8001` | URL backendu (build-time) |

---

## Aktualizacja yt-dlp

yt-dlp aktualizuje się często (YouTube ciągle coś zmienia). Aktualizacja:

```bash
docker-compose exec backend yt-dlp -U
# lub rebuild
docker-compose up -d --build backend
```

---

## Troubleshooting

**"Could not get audio URL"** → yt-dlp nieaktualne, uruchom aktualizację

**Stream się nie zaczyna** → sprawdź czy backend działa: `curl http://IP:8001/api/health`

**Pliki nie pojawiają się w Navidrome** → sprawdź czy ścieżka do muzyki jest taka sama
