# Job Agent AI Frontend

Web interface for browsing vacancies, reviewing skill matches, and managing a skills profile.

The initial source and test fixtures were copied from the released [Job Agent backend revision](https://github.com/AlexS968/job-agent/tree/83306863aba9a7cc5f7b12fcc4e0ca2ed7960e10). The directory layout keeps the released Node tests and fixture references intact during the initial import.

Run the imported Node tests with Node.js 24.

```sh
node --test infra/page/tests/*.test.js
```

The two browser journeys are included for the frontend migration. Running them requires the browser and the matching backend test servers from the pinned revision. The migration will wire those servers into frontend CI.
