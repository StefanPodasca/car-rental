import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

// Doua scenarii rulate in paralel, timp de 30 de secunde:
//  - catalog: 10 utilizatori virtuali cer catalogul (cautare pe perioada + categorie)
//  - my_rentals: 10 clienti autentificati cer "Rezervarile mele"
export const options = {
    noCookiesReset: true, // pastreaza cookie-ul de sesiune intre iteratii
    scenarios: {
        catalog: { executor: 'constant-vus', vus: 10, duration: '30s', exec: 'catalog' },
        my_rentals: { executor: 'constant-vus', vus: 10, duration: '30s', exec: 'myRentals' },
    },
    thresholds: {
        http_req_failed: ['rate<0.01'],
        checks: ['rate>0.99'],
        'http_req_duration{scenario:catalog}': ['p(95)<500'],
        'http_req_duration{scenario:my_rentals}': ['p(95)<100'],
    },
};

export function catalog() {
    const res = http.get(
        `${BASE_URL}/catalog?data_start=2024-03-01&data_end=2024-03-05&category_id=3`
    );
    check(res, { 'catalog: status 200': (r) => r.status === 200 });
}

// fiecare utilizator virtual se autentifica o singura data (bcrypt este lent intentionat),
// apoi cere repetat pagina; cookie-ul de sesiune este pastrat automat de k6
let loggedIn = false;

export function myRentals() {
    if (!loggedIn) {
        const n = 1 + Math.floor(Math.random() * 20000);
        http.post(`${BASE_URL}/login`, { email: `user${n}@example.com`, parola: 'Parola123!' });
        loggedIn = true;
    }
    const res = http.get(`${BASE_URL}/my-rentals`);
    check(res, {
        'my-rentals: status 200 si pagina corecta': (r) =>
            r.status === 200 && r.body.includes('Rezervarile mele'),
    });
}