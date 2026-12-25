# Database

Not connected to the app yet. No Supabase project exists, so nothing here is live.

| Table | Holds | The student can |
| --- | --- | --- |
| `plans` | One row per student: the same object the app keeps in the browser | Read, save and delete their own |
| `calendar_links` | When the Loop link was last read, any problem, and the last good copy | Read and remove their own |
| `calendar_link_secrets` | The Loop link, encrypted by the server | Nothing, not even see their own |

- `migrations/` holds the tables and access rules. Never edit one that has been applied; add a new file.
- `tests/run.sh` builds a throwaway database and checks the rules, including that student A cannot reach student B's data.
  `tests/stand-in.sql` imitates the parts of Supabase the rules need, so check once against a real project too.
- A plan is one object, not a table per record type. The app already saves it that way, and a stale device is caught by `revision`.
