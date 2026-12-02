# Platformă de închiriere auto – Documentație

Proiect individual, realizat cu un singur SGBD relațional (PostgreSQL).
Documentul se completează pe parcursul etapelor proiectului.

## 1. Domeniul temei

Aplicația modelează activitatea unei firme de închirieri auto cu un singur punct de lucru, în Galați. Firma deține un parc de mașini, grupate pe categorii (economy, compact, SUV, premium, van). Clienții pot vedea mașinile disponibile, pot face rezervări pe o perioadă aleasă, pot adăuga opțiuni suplimentare (GPS, scaun pentru copii etc.) și pot plăti. Preluarea și returnarea mașinilor se fac la sediul din Galați. Angajații firmei gestionează predarea și returnarea mașinilor, iar administratorul gestionează întreaga platformă.

Problema rezolvată: înlocuirea evidenței pe hârtie sau în foi de calcul cu o platformă web care ține la zi disponibilitatea mașinilor, evită suprapunerea rezervărilor și oferă rapoarte despre activitatea firmei.

## 2. Actori și roluri

Aplicația are 3 roluri de bază, cu drepturi de acces diferite (detaliate în secțiunea 6).

| Rol | Ce poate face |
|---|---|
| **Client** | Își creează cont, vede catalogul de mașini, face rezervări, își vede și anulează propriile rezervări. |
| **Angajat** | Vede și editează toate rezervările, mașinile și plățile (confirmă rezervări, înregistrează predarea și returnarea, înregistrează plăți). Nu gestionează utilizatori, categorii, opțiuni sau roluri și nu poate șterge date. |
| **Admin** | Are acces complet: CRUD pe toate entitățile (utilizatori, mașini, categorii, opțiuni suplimentare, rezervări, plăți, roluri), singurul care poate șterge, generează rapoarte. |

Cele 3 roluri de bază sunt protejate: nu pot fi redenumite sau șterse. Administratorul poate crea roluri suplimentare, care nu au drepturi speciale (văd doar catalogul public).

## 3. Procesele principale

1. **Înregistrare și autentificare.** Utilizatorul își creează cont (parola se stochează hash-uită) și se autentifică. Contul nou are rolul client.
2. **Căutare mașini.** Oricine (și vizitatorul neautentificat) alege perioada și categoria în catalog. Sunt afișate doar mașinile care nu au rezervări suprapuse în acea perioadă.
3. **Rezervare.** Clientul autentificat alege mașina din catalog, confirmă perioada și, opțional, opțiuni suplimentare. Sistemul calculează prețul total (zile × (preț mașină + opțiunile alese)). Rezervarea pornește în starea *în așteptare*. Angajatul poate crea rezervări și în numele unui client.
4. **Confirmare.** Un angajat confirmă rezervarea (*confirmată*).
5. **Predare.** La preluare, la sediul din Galați, angajatul marchează rezervarea *activă*, iar mașina *închiriată*.
6. **Returnare.** La returnare, angajatul marchează rezervarea *finalizată*, iar mașina redevine *disponibilă*.
7. **Plată.** Pentru fiecare rezervare se înregistrează una sau mai multe plăți (numerar, card, transfer).
8. **Anulare.** Clientul poate anula o rezervare înainte de predare (*anulată*).
9. **Raportare.** Adminul generează rapoarte din date, exportabile în PDF, CSV sau Excel.

## 4. Datele păstrate (entități)

Modelul are 8 tabele. Schema completă este în `db/init/01_schema.sql`. În plus, biblioteca de sesiuni creează automat tabela tehnică `session` (sesiunile active), care nu face parte din modelul de date al domeniului.

| Tabel | Descriere | Câmpuri principale |
|---|---|---|
| `roles` | Rolurile din aplicație | id, nume (unic, nevid) |
| `users` | Conturile utilizatorilor | id, nume, email (unic), parola_hash, telefon, role_id |
| `categories` | Categoriile de mașini | id, nume (unic), descriere |
| `cars` | Parcul auto | id, marcă, model, an, număr înmatriculare (unic), preț pe zi, stare, category_id , preț pe zi, stare, poză (cale către imagine, opțională), category_id |
| `rentals` | Rezervările / închirierile | id, user_id, car_id, data_start, data_end, stare, preț_total |
| `payments` | Plățile pentru rezervări | id, rental_id, sumă, metodă, dată |
| `extras` | Opțiuni suplimentare | id, nume (unic), preț pe zi |
| `rental_extras` | Opțiunile alese la o rezervare | rental_id, extra_id, cantitate |

### Relații

- un rol are mulți utilizatori (`roles` 1 – N `users`)
- o categorie are multe mașini (`categories` 1 – N `cars`)
- un utilizator are multe rezervări (`users` 1 – N `rentals`)
- o mașină apare în multe rezervări, în perioade diferite (`cars` 1 – N `rentals`)
- o rezervare are una sau mai multe plăți (`rentals` 1 – N `payments`)
- o rezervare poate avea mai multe opțiuni, iar o opțiune apare în mai multe rezervări (`rentals` N – N `extras`, prin `rental_extras`)

### Constrângeri

- `users.email`, `cars.numar_inmatriculare`, `categories.nume`, `extras.nume` și `roles.nume` sunt unice
- `cars.pret_pe_zi > 0`, `extras.pret_pe_zi > 0` și `payments.suma > 0`
- `rental_extras.cantitate > 0`
- `rentals.data_end > rentals.data_start`
- cheie primară compusă `(rental_id, extra_id)` în `rental_extras`
- stările (mașină, rezervare) și metodele de plată sunt limitate la valori permise
- numele rolului nu poate fi gol
- chei străine pe toate relațiile: `ON DELETE RESTRICT` pentru entitățile de referință (o mașină, o categorie, un utilizator sau un rol folosite nu pot fi șterse) și `ON DELETE CASCADE` pentru datele dependente (plățile și opțiunile unei rezervări șterse)
- constrângere `EXCLUDE` cu `daterange` (extensia `btree_gist`): aceeași mașină nu poate avea două rezervări neanulate cu perioade suprapuse

### Indecși

Pe lângă indecșii creați automat de PostgreSQL (pentru `PRIMARY KEY`, `UNIQUE` și pentru constrângerea `EXCLUDE`), proiectul definește 4 indecși, în `db/init/03_indexes.sql`. PostgreSQL nu creează automat indecși pentru cheile străine. Fiecare index este justificat prin planuri de execuție în secțiunea 8.

| Index | Coloane | Interogarea pe care o ajută |
|---|---|---|
| `idx_rentals_user_id` | `rentals(user_id)` | „Rezervările mele” și orice căutare de rezervări după client |
| `idx_payments_rental_id` | `payments(rental_id)` | suma plătită pentru fiecare rezervare |
| `idx_users_email_lower` (unic) | `users(lower(email))` | autentificarea; indexul unic existent pe `email` nu poate fi folosit pentru `lower(email)` |
| `idx_payments_data_plata` | `payments(data_plata)` | rapoarte de încasări pe perioade |

## 5. Reguli de business

- O mașină nu poate fi rezervată pentru perioade care se suprapun; rezervările anulate nu blochează mașina.
- Prețul total se calculează automat pe server la salvarea rezervării: numărul de zile × (prețul mașinii + prețul opțiunilor × cantitate). La editare se recalculează.
- Rezervarea și opțiunile ei se salvează într-o tranzacție: ori se salvează complet, ori deloc.
- Suma plăților unei rezervări nu poate depăși prețul total; verificarea se face într-o tranzacție, cu rezervarea blocată.
- Un client poate rezerva doar mașini care nu sunt în service, doar începând de azi, și doar în numele lui.
- Un client își poate anula rezervările doar cât timp sunt în starea *în așteptare* sau *confirmată*.
- Un client vede doar propriile rezervări și suma plătită pentru ele.
- Parola are minimum 8 caractere și se stochează hash-uită cu bcrypt. La editarea unui utilizator, parola se schimbă doar dacă este completată.
- Rolurile de bază (client, angajat, admin) nu pot fi modificate sau șterse.
- Orice ștergere este permisă doar administratorului.
- Preluarea și returnarea se fac la sediul din Galați.

## 6. Autentificare și autorizare

### 6.1 Stocarea parolelor

Parolele nu sunt păstrate niciodată în clar. La crearea unui cont (înregistrare sau adăugare de către admin), aplicația calculează hash-ul parolei cu algoritmul **bcrypt** (biblioteca `bcryptjs`, cost 10) și salvează doar hash-ul, în coloana `users.parola_hash`. bcrypt adaugă automat o „sare” aleatoare, deci două utilizatori cu aceeași parolă au hash-uri diferite, iar hash-ul nu poate fi inversat. Parolele din datele de test (fixtures) sunt hash-uite la fel, direct în baza de date, cu extensia `pgcrypto`, deci conturile de test se pot autentifica.

### 6.2 Autentificarea (login)

1. Utilizatorul trimite emailul și parola din formularul `/login`.
2. Aplicația caută utilizatorul după email (fără a ține cont de litere mari/mici) și compară parola introdusă cu hash-ul din baza de date, cu `bcrypt.compare`.
3. Dacă emailul nu există sau parola e greșită, mesajul este același („Email sau parola incorecte”), ca să nu se poată afla ce emailuri au cont. Pentru același motiv, când emailul nu există, aplicația compară oricum parola cu un hash fals, ca timpul de răspuns să fie asemănător.
4. Dacă datele sunt corecte, se creează o sesiune nouă.

### 6.3 Sesiunile

Aplicația folosește **sesiuni pe server** (`express-session`):

- după login, serverul reține în sesiune doar `id`, `nume`, `email` și `rol` ale utilizatorului (niciodată parola sau hash-ul);
- browserul primește doar un cookie (`connect.sid`) cu identificatorul sesiunii, semnat cu o cheie secretă (`SESSION_SECRET`, păstrată în `.env`, nu în repository);
- cookie-ul este `HttpOnly` (nu poate fi citit din JavaScript), `SameSite=Lax` (nu se trimite la cereri POST venite de pe alte site-uri) și expiră după 8 ore;
- sesiunile se stochează în **PostgreSQL** (biblioteca `connect-pg-simple`, tabela `session`), deci nu se pierd când serverul repornește;
- identificatorul sesiunii se **regenerează** la login, ca să nu poată fi fixat dinainte de un atacator (*session fixation*);
- la `Iesire` (logout) sesiunea este ștearsă din baza de date, iar cookie-ul este eliminat.

### 6.4 Înregistrarea

Formularul `/register` creează conturi doar cu rolul **client** (rolul este setat de server, nu ales de utilizator). Parola trebuie să aibă minimum 8 caractere și să fie repetată identic. Emailul este unic. După creare, utilizatorul este autentificat direct.

### 6.5 Autorizarea pe roluri

Pentru fiecare cerere, un middleware (`requireRole`) verifică în server rolul din sesiune:

- utilizator neautentificat → este trimis la `/login`;
- utilizator autentificat, dar fără dreptul necesar → pagina **403 – Acces interzis**.

Verificarea se face în server, nu doar prin ascunderea linkurilor din meniu, deci un URL scris direct în browser este refuzat în același fel.

| Zonă | Vizitator | Client | Angajat | Admin |
|---|---|---|---|---|
| Catalog (`/catalog`) | da | da | da | da |
| Rezervările mele (`/my-rentals`) | nu | da (doar ale lui) | nu | nu |
| Mașini, Rezervări, Plăți (adăugare și editare) | nu | nu | da | da |
| Categorii, Opțiuni, Utilizatori, Roluri, Rapoarte | nu | nu | nu | da |
| Orice ștergere | nu | nu | nu | da |

Meniul de navigare afișează doar linkurile la care rolul are acces, iar butoanele „Șterge” apar doar pentru admin. Un client nu poate vedea sau anula rezervările altcuiva: interogările din „Rezervările mele” filtrează după identificatorul utilizatorului din sesiune.

### 6.6 Conturi de test

Toate au parola `Parola123!`.

| Rol | Email |
|---|---|
| admin | admin@carrental.ro |
| angajat | maria@carrental.ro |
| client | ioana@example.com |

### 6.7 Limitări cunoscute

- Formularele nu au token CSRF; protecția de bază este cookie-ul `SameSite=Lax`.
- Cookie-ul nu are indicatorul `Secure`, pentru că aplicația rulează local, fără HTTPS. Într-un mediu real, ar trebui activat.
- Nu există limitare a numărului de încercări de login.

## 7. Pagini din interfață

Toate paginile au în partea de sus un meniu de navigare, care arată doar linkurile accesibile rolului curent. Pentru fiecare entitate de gestiune există aceeași structură: lista (`/entitate`), formularul de adăugare (`/entitate/new`) și formularul de editare (`/entitate/:id/edit`). Ștergerea se face din listă, cu confirmare, și doar de către admin. Erorile (valori invalide, duplicate, încălcări de constrângeri) sunt afișate în roșu, în aceeași pagină, iar datele introduse rămân în formular.

### 7.1 Autentificare – `/login` și `/register`

- **Scop:** autentificarea și crearea contului de client.
- **Acțiuni:** login, înregistrare, logout (butonul „Ieșire” din meniu).
- **Validări:** vezi secțiunea 6.
- **Acces:** vizitatori (utilizatorul deja autentificat este redirecționat).

### 7.2 Catalog – `/catalog`

- **Scop:** căutarea mașinilor libere, pentru oricine.
- **Date afișate:** marcă, model, an, categorie, preț pe zi; după alegerea perioadei, și prețul estimat,cardurile afișează poza mașinii; mașinile fără poză folosesc o imagine implicită
- **Acțiuni:** filtrare după perioadă și categorie; link „Rezervă” către formularul de rezervare (pentru vizitatori și clienți; vizitatorul este trimis la login).
- **Validări:** datele trebuie să fie valide, iar data de sfârșit după cea de început. Mașinile în service și cele cu rezervări suprapuse nu sunt afișate.
- **Acces:** toți.

### 7.3 Rezervările mele – `/my-rentals`

- **Scop:** clientul își vede și își gestionează rezervările.
- **Date afișate:** mașina, perioada, starea, opțiunile, prețul total, suma plătită.
- **Acțiuni:** formular de rezervare nouă (`/my-rentals/new`, cu opțiuni suplimentare; prețul se calculează automat) și anularea rezervărilor în așteptare sau confirmate.
- **Validări:** perioada nu poate începe în trecut; mașina nu poate fi rezervată în perioade suprapuse; mașina nu poate fi în service.
- **Acces:** client, doar propriile rezervări.

### 7.4 Acces interzis – 403

Pagina afișată când utilizatorul nu are dreptul să acceseze un URL.

### 7.5 Mașini – `/cars`

- **Scop:** gestionarea parcului auto.
- **Date afișate:** ID, marcă, model, an, număr de înmatriculare, categorie, preț pe zi, stare (disponibilă / închiriată / service).
- **Acțiuni:** adăugare, editare, ștergere. În formular, categoria și starea se aleg din liste.
- **Validări:** numărul de înmatriculare este unic; anul între 2000 și 2100; prețul pozitiv. O mașină care are rezervări nu poate fi ștearsă.
- **Acces:** angajat și admin; ștergerea doar admin.

### 7.6 Categorii – `/categories`

- **Scop:** gestionarea categoriilor de mașini.
- **Date afișate:** ID, nume, descriere, numărul de mașini din categorie.
- **Acțiuni:** adăugare, editare, ștergere.
- **Validări:** numele este unic (maxim 50 de caractere). O categorie care conține mașini nu poate fi ștearsă.
- **Acces:** admin.

### 7.7 Opțiuni suplimentare – `/extras`

- **Scop:** gestionarea opțiunilor care se pot adăuga la o rezervare (GPS, scaun copil, asigurare completă, șofer suplimentar).
- **Date afișate:** ID, nume, preț pe zi, numărul de rezervări în care e folosită opțiunea.
- **Acțiuni:** adăugare, editare, ștergere.
- **Validări:** numele este unic; prețul este pozitiv. O opțiune folosită într-o rezervare nu poate fi ștearsă.
- **Acces:** admin.

### 7.8 Utilizatori – `/users`

- **Scop:** gestionarea conturilor.
- **Date afișate:** ID, nume, email, telefon, rol, data creării. Parola nu este afișată niciodată.
- **Acțiuni:** adăugare, editare, ștergere. Rolul se alege dintr-o listă. La editare, câmpul pentru parolă se lasă gol pentru a păstra parola actuală.
- **Validări:** email unic; parola de minimum 8 caractere, stocată hash-uită. Un utilizator care are rezervări nu poate fi șters.
- **Acces:** admin.

### 7.9 Rezervări – `/rentals`

- **Scop:** gestionarea tuturor rezervărilor.
- **Date afișate:** ID, client, mașină (cu număr de înmatriculare), perioada, stare (în așteptare / confirmată / activă / finalizată / anulată), opțiunile alese cu cantitatea, prețul total, suma plătită.
- **Acțiuni:** adăugare, editare, ștergere. În formular se aleg clientul, mașina, perioada, starea și opțiunile suplimentare (bifare + cantitate). Prețul total se calculează automat și nu se introduce manual.
- **Validări:** data de sfârșit trebuie să fie după cea de început; mașina nu poate fi rezervată în perioade suprapuse (baza de date refuză rezervarea). Ștergerea unei rezervări șterge și plățile și opțiunile ei.
- **Acces:** angajat și admin; ștergerea doar admin.

### 7.10 Plăți – `/payments`

- **Scop:** înregistrarea plăților pentru rezervări.
- **Date afișate:** ID, rezervarea, clientul, mașina, suma, metoda (numerar / card / transfer), data plății.
- **Acțiuni:** adăugare, editare, ștergere. În formular, fiecare rezervare din listă arată prețul total și suma deja plătită.
- **Validări:** suma este pozitivă; suma plăților unei rezervări nu poate depăși prețul total (mesajul indică suma rămasă de plată).
- **Acces:** angajat și admin; ștergerea doar admin.

### 7.11 Roluri – `/roles`

- **Scop:** gestionarea rolurilor.
- **Date afișate:** ID, nume, numărul de utilizatori cu rolul respectiv. Rolurile de bază sunt marcate „rol de bază” și nu au butoane de editare sau ștergere.
- **Acțiuni:** adăugare, editare, ștergere pentru rolurile noi (numele se salvează cu litere mici).
- **Validări:** numele este unic și nevid (maxim 20 de caractere). Un rol cu utilizatori nu poate fi șters; rolurile de bază nu pot fi modificate.
- **Acces:** admin.

### 7.12 Rapoarte – `/reports`

- **Scop:** generarea de rapoarte din datele aplicației, pentru administrator.
- **Date afișate:** pagina principală listează cele 3 rapoarte (venituri pe lună, cele mai închiriate mașini, rezervări pe client), fiecare cu filtrele lui (perioadă, numărul de rânduri) și patru butoane: vizualizare în pagină, CSV, Excel, PDF. Vizualizarea afișează tabelul și linkuri de export cu aceleași filtre.
- **Acțiuni:** filtrare, vizualizare, descărcare în CSV / Excel / PDF.
- **Validări:** datele trebuie să fie valide, iar data de sfârșit nu poate fi înaintea celei de început; numărul de rânduri este între 1 și 100.
- **Acces:** admin.

## 8. Performanță: indecși și load test

### 8.1 Mediul de măsurare

Cu datele de test obișnuite (câteva zeci de rânduri), PostgreSQL citește oricum tabelele întregi, deci un index nu se vede. De aceea măsurătorile se fac pe o bază de date separată, `carrental_perf`, creată în același container Docker, cu schema din `db/init/01_schema.sql` și date generate de `db/perf/seed_large.sql`:

| Tabel | Rânduri |
|---|---|
| `users` | 20.002 |
| `cars` | 2.000 |
| `rentals` | 200.000 |
| `rental_extras` | 100.000 |
| `payments` | 250.000 |

Baza `carrental_perf` este creată fără indecșii din `03_indexes.sql`, apoi aceștia sunt adăugați, ca să se poată compara „înainte” cu „după”. Baza de date a aplicației rămâne neschimbată. Scripturile sunt în `db/perf/`: `seed_large.sql` (datele), `explain.sql` (interogările măsurate) și `drop_indexes.sql` (eliminarea indecșilor, pentru repetarea testului „înainte”). Rezultatele brute sunt în `docs/explain-inainte.txt`, `docs/explain-dupa.txt`, `docs/load-inainte.txt` și `docs/load-dupa.txt`.

### 8.2 Planurile de execuție, înainte și după

Fiecare interogare este măsurată cu `EXPLAIN (ANALYZE, BUFFERS)`, rulată de două ori (a doua rulare, cu memoria cache încălzită, este cea păstrată).

| Interogarea | Plan înainte | Plan după | Timp înainte | Timp după | Îmbunătățire |
|---|---|---|---|---|---|
| **Q1** „Rezervările mele” (rezervările unui client, cu suma plătită și opțiunile) | `Parallel Seq Scan on rentals` (aproape toate cele 200.000 de rânduri verificate) și, pentru fiecare dintre cele 10 rezervări, `Seq Scan on payments` (250.000 de rânduri citite de fiecare dată; `loops=10`) | `Bitmap Index Scan` pe `idx_rentals_user_id`, apoi `Index Scan` pe `idx_payments_rental_id` pentru fiecare rezervare (`loops=10`) | 71,0 ms | 0,44 ms | de ~160 de ori |
| **Q2** Autentificare (căutare după `lower(email)`) | `Seq Scan on users`, 20.001 rânduri respinse de filtru | `Index Scan` pe `idx_users_email_lower` | 4,41 ms | 0,035 ms | de ~126 de ori |
| **Q3** Catalog (mașini libere într-o perioadă, pe categorie) | `Bitmap Index Scan` pe `rentals_car_id_daterange_excl` | același | 13,9 ms | 13,8 ms | neschimbat |
| **Q4** Raport (încasări pe metodă de plată, într-o săptămână) | `Parallel Seq Scan on payments` (~124.000 de rânduri respinse de filtru) | `Bitmap Index Scan` pe `idx_payments_data_plata` (2.912 rânduri citite) | 6,9 ms | 1,46 ms | de ~4,8 ori |

**Observații:**

- **Q1:** subinterogarea care calculează suma plătită se execută pentru fiecare rezervare a clientului. Fără index pe `payments(rental_id)`, fiecare execuție citește tot tabelul de 250.000 de rânduri (~6,6 ms de fiecare dată, adică aproximativ 66 din cele 71 ms ale interogării); cu index, este o citire directă. Indexul pe `rentals(user_id)` înlocuiește citirea celor 200.000 de rezervări cu o căutare directă a celor 10 ale clientului.
- **Q2:** indexul unic existent pe `email` este construit pe valoarea coloanei, nu pe `lower(email)`, așa că nu poate fi folosit. Indexul pe expresie rezolvă problema și interzice, în plus, două conturi care diferă doar prin litere mari/mici.
- **Q3:** nu are nevoie de un index nou. Constrângerea `EXCLUDE` care interzice rezervările suprapuse creează automat un index GiST pe (mașină, perioadă), iar catalogul îl folosește deja. Cei ~14 ms vin din numărul mare de rezervări care se suprapun cu perioada aleasă (aproximativ 1.600).
- **Q4:** câștigul este mai mic decât la celelalte, pentru că PostgreSQL face deja o citire paralelă eficientă, iar săptămâna aleasă conține ~1,2% din plăți.

### 8.3 Load test

Testul rulează cu **k6** (în Docker, `grafana/k6`), script în `tests/load/load-test.js`, împotriva aplicației pornite pe baza `carrental_perf`. Sunt 20 de utilizatori virtuali, timp de 30 de secunde, în două scenarii paralele:

- **catalog:** 10 utilizatori cer `/catalog` cu filtre pe perioadă și categorie (interogarea Q3);
- **my_rentals:** 10 clienți se autentifică o singură dată (bcrypt este lent intenționat, deci repetarea lui ar masca efectul indecșilor), apoi cer repetat „Rezervările mele” (interogările Q1 și Q2).

Fiecare cerere este verificată (`checks`: status 200 și pagina corectă), iar pragurile sunt: cereri eșuate sub 1%, verificări reușite peste 99%, catalog p(95) sub 500 ms, „Rezervările mele” p(95) sub 100 ms.

| Metrică | Fără indecși | Cu indecși | Schimbare |
|---|---|---|---|
| Cereri totale | 5.295 | 12.121 | +129% |
| **Cereri pe secundă** | **175,8** | **403,5** | de 2,3 ori mai multe |
| Rezervările mele, medie | 197,5 ms | 46,0 ms | de 4,3 ori mai rapid |
| **Rezervările mele, p(95)** | **234,7 ms** | **55,3 ms** | de 4,2 ori mai rapid |
| Catalog, medie | 79,4 ms | 53,3 ms | −33% |
| Catalog, p(95) | 106,3 ms | 60,7 ms | −43% |
| Cereri eșuate | 0% | 0% | – |
| Verificări reușite | 100% | 100% | – |
| Prag „Rezervările mele” p(95) < 100 ms | depășit (✗) | respectat (✓) | – |

**Interpretare:**

- Îmbunătățirea din load test (~4 ori) este mai mică decât cea din planuri (~160 de ori), pentru că o cerere HTTP include și citirea sesiunii din PostgreSQL, randarea paginii și transmiterea ei. Indexul accelerează doar partea de interogare.
- Catalogul s-a îmbunătățit deși planul lui nu s-a schimbat: cele două scenarii rulează în paralel pe aceeași bază de date, iar citirile complete de tabele de la „Rezervările mele” încetineau și catalogul.
- După indexare, latența medie (~49 ms) este aproximativ numărul de utilizatori împărțit la numărul de cereri pe secundă (20 / 403), adică sistemul este limitat de aplicația Node.js, nu de baza de date.

### 8.4 Limitări

- k6, aplicația și baza de date rulează pe același calculator, deci valorile absolute depind de el; relevantă este comparația înainte / după.
- Fiecare variantă a fost măsurată o singură dată.
- Listele mari (catalogul, rezervările) nu sunt paginate: pe baza mare, catalogul afișează toate cele 2.000 de mașini. Paginarea (`LIMIT` / `OFFSET`) este o îmbunătățire posibilă.
- Autentificarea nu este inclusă în încărcare: costul ei este dominat de bcrypt, nu de baza de date.

### 8.5 Repetarea măsurătorilor

```
docker compose up -d
docker exec -it car-rental-db psql -U carrental -d postgres -c "CREATE DATABASE carrental_perf;"
docker exec -it car-rental-db psql -U carrental -d carrental_perf -f /docker-entrypoint-initdb.d/01_schema.sql
docker exec -it car-rental-db psql -U carrental -d carrental_perf -f /perf/seed_large.sql
docker exec -i car-rental-db psql -U carrental -d carrental_perf -P pager=off -f /perf/explain.sql
docker exec -it car-rental-db psql -U carrental -d carrental_perf -f /docker-entrypoint-initdb.d/03_indexes.sql
docker exec -i car-rental-db psql -U carrental -d carrental_perf -P pager=off -f /perf/explain.sql
```

Pentru load test, aplicația se pornește pe baza mare (`$env:DB_NAME='carrental_perf'; npm start`), apoi:

```
docker run --rm -v "${PWD}\tests\load:/scripts" -e BASE_URL=http://host.docker.internal:3000 grafana/k6 run /scripts/load-test.js
```

## 9. Rapoarte

### 9.1 Rapoartele

Toate rapoartele sunt generate din baza de date, la cerere, și accesibile doar administratorului, la `/reports`.

| Raport | Ce arată | Filtre | Coloane |
|---|---|---|---|
| **Venituri pe lună** (`/reports/venituri-lunare`) | Încasările fiecărei luni, pe metoda de plată, cu rând de total | perioadă (după data plății) | lună, număr de plăți, numerar, card, transfer, total |
| **Cele mai închiriate mașini** (`/reports/masini-top`) | Mașinile ordonate după numărul de rezervări neanulate | perioadă (după începutul rezervării), primele N | marcă, model, număr de înmatriculare, rezervări, zile închiriate, venit din rezervări |
| **Rezervări pe client** (`/reports/rezervari-per-client`) | Clienții cu rezervări, ordonați după suma rezervată | perioadă (după începutul rezervării), primii N | client, email, rezervări, total rezervat, total plătit |

Fiecare raport poate fi vizualizat în pagină sau descărcat în **trei formate**: CSV, Excel (.xlsx) și PDF.

### 9.2 Formatele de export

| Format | Implementare | Detalii |
|---|---|---|
| **CSV** | generat în aplicație | separator `;` (potrivit pentru Excel în limba română), codificare UTF-8 cu BOM, ghilimele pentru valorile cu separator, protecție împotriva „CSV injection” (celulele text care încep cu `=`, `+`, `-` sau `@` sunt prefixate cu apostrof) |
| **Excel** | biblioteca `exceljs` | antet îngroșat, rând de antet fix la derulare, lățimi de coloană, format numeric cu două zecimale, filtru pe antet, rând de total îngroșat |
| **PDF** | biblioteca `pdfkit` | pagină A4, titlu, data generării și filtrele aplicate, tabel cu antet repetat pe fiecare pagină, numerele aliniate la dreapta, rând de total îngroșat |

### 9.3 Cum este implementat

- `src/services/reportDefinitions.js` conține definiția fiecărui raport: titlul, coloanele (cu tipul lor: text, număr întreg sau sumă) și interogarea SQL care produce datele.
- `src/services/exporters.js` conține generatoarele de CSV, Excel și PDF, comune tuturor rapoartelor.
- `src/routes/reports.js` are un singur punct de intrare, `GET /reports/:name?format=html|csv|xlsx|pdf`, plus filtrele în adresă. Un raport nou se adaugă printr-o singură definiție, fără cod nou de export.
- Interogările folosesc agregări SQL (`count`, `sum`, `FILTER`, `GROUP BY`, `HAVING`) și parametri, iar sumele sunt convertite din text în numere înainte de export.

### 9.4 Securitate și validare

- Rapoartele sunt protejate ca restul paginilor de administrare: neautentificat → login, fără rolul admin → 403. Protecția se aplică și descărcărilor directe (de exemplu `/reports/venituri-lunare?format=csv`).
- Filtrele sunt validate (date reale, ordine corectă, număr de rânduri limitat la 100), iar interogările sunt parametrizate.
- Datele afișate în pagină sunt escapate automat de EJS.

### 9.5 Limitări

- Fontul standard din PDF nu are diacritice, deci acestea sunt înlocuite cu literele de bază (ș → s).
- Vizualizarea în pagină nu este paginată; numărul de rânduri la rapoartele „top” este limitat la 100.
- Rapoartele se calculează la fiecare cerere; pentru volume foarte mari ar putea fi păstrate în cache.

## 10. Stadiul cerințelor

| # | Cerință | Etapa | Stare |
|---|---|---|---|
| 1 | Documentație (domeniu + pagini) | 0, 2 | Domeniul, paginile, autentificarea, performanța și rapoartele sunt descrise |
| 2 | Model de date (minimum 6 tabele, relații, constrângeri) | 1 | Gata (8 tabele) |
| 3 | Fixtures (date de test la pornirea serviciului) | 1 | Gata |
| 4 | Operații CRUD pentru toate entitățile | 2 | Gata (toate cele 8 tabele; `rental_extras` se gestionează din formularul rezervării) |
| 5 | Autentificare (parole, sesiuni sau tokenuri) | 3 | Gata (bcrypt, sesiuni în PostgreSQL; vezi secțiunea 6) |
| 6 | Roluri (minimum 3, drepturi diferite) | 3 | Gata (client, angajat, admin; vezi secțiunea 6.5) |
| 7 | Indecși, justificați prin planuri de execuție înainte/după | 4 | Gata (4 indecși; vezi secțiunile 4 și 8.2) |
| 8 | Load test cu rezultate măsurate | 4 | Gata (k6; vezi secțiunea 8.3) |
| 9 | Rapoarte în PDF, CSV sau Excel | 5 | Gata (3 rapoarte, fiecare în CSV, Excel și PDF; vezi secțiunea 9) |