# Reading Loop calendar links

Not connected to the app yet, and not deployed anywhere.

`_shared/loop-link.js` accepts a Loop calendar export link, fetches it safely, encrypts it, and refreshes it.
It has no dependencies and runs in Node and Deno. Tests: `node --test`.

- Only `https://loop.dcu.ie/…/calendar/export_execute.php` with a user id and token is accepted, also after redirects.
- The address is looked up once, checked, and that same address is used for the connection, so a second lookup can't swap in a private one. Every redirect is checked again.
- 10 seconds, 2 MB and 3 redirects at most.
- The link is encrypted with a key kept in the server's secrets (`openssl rand -base64 32`) and tied to one student. Errors never contain it.
- **When deploying:** turn off request logging for the function that receives a link, and send the link in the request body, never in the address.

Still to write once there is a project: the small functions that check who is signed in and call `addLink` and `refreshLinks`.
Lookup pinning was tested in Node 22 and Deno 2.9. Test it again in Supabase's own runtime before the first real link.
