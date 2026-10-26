const fs = require("fs");
const path = require("path");
const { google } = require("googleapis");

const credentials = require("./credentials.json");

const {
    client_id,
    client_secret
} = credentials.web;


// ==========================================
// REDIRECT URI
// ==========================================

const REDIRECT_URI =
    process.env.GOOGLE_REDIRECT_URI ||
    "http://localhost:3000/oauth2callback";
console.log(
    "Google OAuth Redirect URI:",
    REDIRECT_URI
);

const oauth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    REDIRECT_URI
);


const TOKEN_PATH =
    path.join(
        __dirname,
        "token.json"
    );


// ==========================================
// LOAD EXISTING TOKEN
// ==========================================

if (fs.existsSync(TOKEN_PATH)) {

    try {

        const savedTokens =
            JSON.parse(
                fs.readFileSync(
                    TOKEN_PATH,
                    "utf8"
                )
            );

        oauth2Client.setCredentials(
            savedTokens
        );

        console.log(
            "Google OAuth token loaded."
        );

        console.log(
            "Refresh token available:",
            Boolean(savedTokens.refresh_token)
        );

    }
    catch (error) {

        console.error(
            "Unable to load Google token:",
            error
        );

    }

}


// ==========================================
// SAVE NEW / REFRESHED TOKENS
// ==========================================

oauth2Client.on(
    "tokens",
    (newTokens) => {

        try {

            let currentTokens = {};

            if (
                fs.existsSync(TOKEN_PATH)
            ) {

                currentTokens =
                    JSON.parse(
                        fs.readFileSync(
                            TOKEN_PATH,
                            "utf8"
                        )
                    );

            }


            const updatedTokens = {
                ...currentTokens,
                ...newTokens
            };


            // Do not accidentally remove the old
            // refresh token when Google only sends
            // a new access token.
            if (
                !newTokens.refresh_token &&
                currentTokens.refresh_token
            ) {

                updatedTokens.refresh_token =
                    currentTokens.refresh_token;

            }


            fs.writeFileSync(
                TOKEN_PATH,
                JSON.stringify(
                    updatedTokens,
                    null,
                    2
                )
            );


            console.log(
                "Google OAuth token automatically updated."
            );

        }
        catch (error) {

            console.error(
                "Unable to save refreshed Google token:",
                error
            );

        }

    }
);


module.exports = {
    google,
    oauth2Client,
    TOKEN_PATH
};