# Keep your bot safe in your own database

Some hosts delete the bot's files when it restarts or updates. With a database, your settings and WhatsApp login are kept
online and come back by themselves. You do not need to write any code or make any tables.

## 1. Get a database link (choose one)

**Supabase** (supabase.com)
1. Sign up and press **New project**. Write down the database password you choose.
2. Press **Connect** at the top of the project.
3. Copy the link under **Session pooler**.
4. Replace `[YOUR-PASSWORD]` in the link with your password.

**Neon** (neon.tech)
1. Sign up and create a project.
2. Press **Connect** and copy the link.

**MongoDB Atlas** (mongodb.com/atlas)
1. Sign up and create a free cluster, with a database user and password.
2. Open **Network Access** and allow access from anywhere.
3. Press **Connect**, then **Drivers**, and copy the link.
4. Replace `<db_password>` in the link with your password.

**MySQL from your hosting panel**
1. Open **Databases** in your panel and create one.
2. Write the link like this: `mysql://USER:PASSWORD@HOST:PORT/DATABASE`

## 2. Give the link to the bot

In your host's **Variables** page add `DATABASE_URL` with your link. If your host has no such page, create a file called
`config.env` next to `session_id.txt` with this line:

    DATABASE_URL=your link

Restart the bot. It sends you a message when the database is connected. Send `.database` at any time to check.

With Docker, put `DATABASE_URL='your link'` in the `.env` file next to `docker-compose.yml`.

The dashboard on the pairing site shows whether your database is saving, and has a **Save now** button.
The link itself is never shown or typed there.

## Good to know
- Use one database for one bot.
- Never send your link in a chat. It contains your password.
- What is saved is locked (encrypted) with your database password. If you change that password while your host has also
  deleted the bot's files, the old copy cannot be opened. You can set your own `DATABASE_SECRET` (any long words) instead;
  keep it the same for ever.
- Saved view-once pictures, downloads and temporary files are not copied, and neither is any single file over 5 MB.
