'use strict';

/**
 * One-off converter: backed-api/resources/views/mail/*.blade.php -> src/views/mail/*.ejs
 * Kept in the repo so the conversion is reproducible / reviewable.
 * Variables are read through `locals.` because some Blade names (e.g. $in) are JS reserved words.
 *
 *   node scripts/convert-blade-templates.js [path-to-lumen-views-mail]
 */
const fs = require('fs');
const path = require('path');

const src = process.argv[2] || path.resolve(__dirname, '..', '..', 'backed-api', 'resources', 'views', 'mail');
const dest = path.resolve(__dirname, '..', 'src', 'views', 'mail');
fs.mkdirSync(dest, { recursive: true });

const SENDMATCHS_LOOP_PHP = /<\?php foreach \(\$Alluser as \$data\) \{ \?>[\s\S]*?<\?php \} \?>/;
const SENDMATCHS_LOOP_EJS = `<% (locals.Alluser || []).forEach(function (data) { %>
            <div class="match-card">
                <img src="<%= locals.publicSiteUrl %>storage/<%= data.user_profile_image %>" alt="Match 1" class="profile-image" width="150" height="auto">
                <div class="match-details">
                    <h5 style="color: red;"><%= data.user_id %></h5>
                    <p><span style="color: red;">Age:</span> <span style="color: green;"><%= yearDiff(data.user_dob) %></span></p>
                    <p><span style="color: red;">Location:</span> <span style="color: green;"><%= (data.user_Permanent_state ?? '') + ',' + (data.user_Permanent_city ?? '') %></span></p>
                    <p><span style="color: red;">Occupation:</span> <span style="color: green;"><%= data.user_employed_In ?? '' %></span> </p>
                    <a href="<%= locals.publicSiteUrl %>v1/member-profile/<%= data.user_id %>" class="cta-button">View Profile</a>
                </div>
            </div>
        <% }) %>`;

function convert(text) {
  return text
    .replace(SENDMATCHS_LOOP_PHP, SENDMATCHS_LOOP_EJS)
    .replace(/\{\{\s*env\('DB_USERNAME'\)\s*\}\}/g, '<%= locals.teamName %>')
    .replace(/<\?php echo html_entity_decode\(htmlspecialchars\(\$messagedata\)\); \?>/g, '<%- locals.messagedata %>')
    .replace(/<\?php echo \$imagepath == '200'\? 'display: none;': 'display: block;' \?>/g,
      "<%= locals.imagepath == '200' ? 'display: none;' : 'display: block;' %>")
    .replace(/<\?php echo \$([A-Za-z_][A-Za-z0-9_]*);?\s*\?>/g, '<%= locals.$1 %>')
    .replace(/\{\{\s*\$([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, '<%= locals.$1 %>');
}

for (const file of fs.readdirSync(src).filter((f) => f.endsWith('.blade.php'))) {
  const out = convert(fs.readFileSync(path.join(src, file), 'utf8'));
  if (/<\?php|\{\{|@foreach|@if/.test(out)) throw new Error(`Unconverted syntax left in ${file}`);
  fs.writeFileSync(path.join(dest, file.replace('.blade.php', '.ejs')), out);
  console.log(`converted ${file}`);
}
