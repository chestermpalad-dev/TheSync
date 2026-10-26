require("dotenv").config();
const express = require("express");
const app = express();
const db = require("./db");
const bcrypt = require("bcrypt");
const path = require("path");
const session = require("express-session");
const nodemailer = require("nodemailer");
const multer = require("multer");
const sharp = require("sharp");
const fs = require("fs");
const crypto = require("crypto");
const { execFile } =
  require("child_process");

const { promisify } =
  require("util");

const execFileAsync =
  promisify(execFile);
const puppeteer =
    require("puppeteer");
    const CertificateTemplate =
    require(
        "./public/certificate-template"
    );
const { google, oauth2Client, TOKEN_PATH } = require("./google");
const drive = google.drive({
  version: "v3",
  auth: oauth2Client,
});
const GOOGLE_FOLDER_ID = process.env.GOOGLE_FOLDER_ID;

if (!GOOGLE_FOLDER_ID) {
  throw new Error("GOOGLE_FOLDER_ID is missing from .env");
}

let pendingUsers = {};

const templateDir = path.join(__dirname, "uploads", "template");

if (!fs.existsSync(templateDir)) {
  fs.mkdirSync(templateDir, { recursive: true });
}

const uploadDir = path.join(__dirname, "uploads", "archive");

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

app.use("/uploads", express.static(path.join(__dirname, "uploads")));

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: "thesync.cstc@gmail.com",
    pass: "osse hpxm iwbs onur",
  },
});

app.use(
  session({
    secret: "thesync_secret_key",
    resave: false,
    saveUninitialized: false,

    cookie: {
      secure: false,
      httpOnly: true,
      sameSite: "lax",
    },
  }),
);

// ============================================================
// BODY PARSERS
// ============================================================

app.use(
  express.urlencoded({
    extended: true,
  }),
);

app.use(
  express.json({
    limit: "100mb",
  }),
);

// ============================================================
// URL SESSION TOKEN
// ============================================================

function ensureUrlSessionToken(req) {

    if (
        !req.session.urlSessionToken
    ) {

        req.session.urlSessionToken =
            crypto.randomUUID();

    }

    return req.session.urlSessionToken;
}


// ============================================================
// DASHBOARD REDIRECT
// ============================================================

function getDashboardRedirect(req) {

    const user =
        req.session?.user;


    if (!user) {

        return "/login.html";

    }


    const token =
        ensureUrlSessionToken(req);


    if (
        user.role === "Chairperson"
    ) {

        return `/app/chairpersondb/${token}`;

    }


    if (
        user.role === "Panelist"
    ) {

        return `/app/panelistdb/${token}`;

    }


    if (
        user.role === "Student"
    ) {

        return `/app/studentdb/${token}`;

    }


    return "/login.html";
}


// ============================================================
// VERIFY URL SESSION TOKEN
// ============================================================

function requireUrlSessionToken(
    req,
    res,
    next
) {

    if (
        !req.session ||
        !req.session.user
    ) {

        return res.redirect(
            "/login.html"
        );

    }


    const expectedToken =
        req.session.urlSessionToken;


    const receivedToken =
        req.params.sessionToken;


    if (
        !expectedToken ||
        !receivedToken ||
        expectedToken !== receivedToken
    ) {

        return res
            .status(403)
            .send(
                "Invalid or expired session URL."
            );

    }


    next();
}
// ============================================================
// ADD PROTECTED PAGE WHITELIST HERE
// ============================================================

const PROTECTED_PAGES = {

    Chairperson: new Set([

        "chairpersonannouncement",
        "chairpersonannouncementedit",
        "chairpersonapproval",
        "chairpersonapprovaldeclined",
        "chairpersonarchive",
        "chairpersonarchiveedit",
        "chairpersonarchiveview",
        "chairpersondb",
        "chairpersondbedit",
        "chairpersondbupload",
        "chairpersonmanuscript",
        "chairpersonmanuscriptdefenseannotationview",
        "chairpersonmanuscriptdefensereport",
        "chairpersonmanuscriptdefensereport2",
        "chairpersonmanuscriptdefensereport3",
        "chairpersonmanuscriptdefensesession",
        "chairpersonmanuscriptdefensesession2",
        "chairpersonmanuscriptfulltranscripts",
        "chairpersonmanuscriptgroupinfo",
        "chairpersonmanuscriptmain",
        "chairpersonmanuscriptplagiarismreport",
        "chairpersonmanuscriptplagiarismreport2",
        "chairpersonmanuscriptview",
        "chairpersonprofile",
        "chairpersonprofileedit",
        "chairpersontemplate",
        "chairpersontemplateedit",
        "chairpersontemplateupload",
        "chairpersontemplateview",
        "chairpersonwordcode",

        "usermanagement",
        "usermanagementchairpersonedit",
        "usermanagementit",
        "usermanagementpanelistedit",
        "usermanagementsabm",
        "usermanagementsphs",
        "usermanagementste",
        "usermanagementsthm",
        "usermanagementstudentedit"

    ]),


    Panelist: new Set([

        "panelistannouncement",
        "panelistannouncementedit",
        "panelistarchive",
        "panelistdb",
        "panelistmanuscript",
        "panelistmanuscriptdefenseannotationview",
        "panelistmanuscriptdefensereport",
        "panelistmanuscriptdefensereport2",
        "panelistmanuscriptdefensereport3",
        "panelistmanuscriptdefensesession",
        "panelistmanuscriptdefensesession2",
        "panelistmanuscriptfulltranscripts",
        "panelistmanuscriptgroupinfo",
        "panelistmanuscriptmain",
        "panelistmanuscriptplagiarismreport",
        "panelistmanuscriptplagiarismreport2",
        "panelistprofile",
        "panelistprofileedit",
        "panelisttemplate",
        "panelisttemplateedit",
        "panelisttemplateupload"

    ]),


    Student: new Set([

        "studentannouncement",
        "studentarchive",
        "studentdb",
        "studentmanuscript",
        "studentmanuscriptcreategroup",
        "studentmanuscriptcreategroupedit",
        "studentmanuscriptdefenseannotationview",
        "studentmanuscriptdefensereport",
        "studentmanuscriptdefensereport2",
        "studentmanuscriptdefensereport3",
        "studentmanuscriptfulltranscripts",
        "studentmanuscriptmain",
        "studentmanuscriptplagiarismreport",
        "studentmanuscriptplagiarismreport2",
        "studentprofile",
        "studentprofileedit",
        "studenttemplate"

    ])

};
// ============================================================
// PAGE FILE NAME MAP
// ============================================================

const PAGE_FILES = {

    usermanagementit:
        "usermanagementIT.html",

    usermanagementsabm:
        "usermanagementSABM.html",

    usermanagementsphs:
        "usermanagementSPHS.html",

    usermanagementste:
        "usermanagementSTE.html",

    usermanagementsthm:
        "usermanagementSTHM.html"

};
// ============================================================
// PREVENT BROWSER CACHE
// ============================================================

app.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",

    Pragma: "no-cache",

    Expires: "0",

    "Surrogate-Control": "no-store",
  });

  next();
});

// ============================================================
// PROTECT HTML PAGES
// MUST BE BEFORE express.static("public")
// ============================================================

app.use((req, res, next) => {
  const page = req.path.toLowerCase();

  if (!page.endsWith(".html")) {
    return next();
  }

  const user = req.session?.user;

  // ====================================================
  // LOGIN / REGISTER / FORGOT PASSWORD
  // LOGGED-IN USERS SHOULD NOT RETURN HERE
  // ====================================================

  const guestOnlyPages = new Set([
    "/login.html",
    "/register.html",
    "/changepasswordemail.html",
  ]);

  if (guestOnlyPages.has(page) && user) {
    return res.redirect(getDashboardRedirect(req));
  }

  // ====================================================
  // REGISTRATION VERIFICATION PAGE
  // ====================================================

  if (page === "/verifyemailreg.html") {
    // Already logged-in users should not
    // access registration verification.

    if (user) {
      return res.redirect(getDashboardRedirect(req));
    }

    /*
     * Allow the verification HTML page to load.
     *
     * The page itself will call:
     *
     * GET /registration-verification-status
     *
     * That endpoint will determine whether
     * there is a valid pending registration.
     */

    return next();
  }

  // ====================================================
  // PASSWORD RESET CODE PAGE
  // ====================================================

  if (page === "/changepasswordcode.html") {
    if (user) {
      return res.redirect(getDashboardRedirect(req));
    }

    const reset = req.session?.passwordReset;

    if (!reset || !reset.email || !reset.expiresAt) {
      return res.redirect("/changepasswordemail.html");
    }

    return next();
  }

  // ====================================================
  // CREATE NEW PASSWORD PAGE
  // CODE MUST ALREADY BE VERIFIED
  // ====================================================

  if (page === "/changepasswordnewpass.html") {
    if (user) {
      return res.redirect(getDashboardRedirect(req));
    }

    const reset = req.session?.passwordReset;

    if (!reset || !reset.email || reset.verified !== true) {
      return res.redirect("/changepasswordemail.html");
    }

    return next();
  }

  // ====================================================
// PROTECTED ROLE PAGES
// REDIRECT OLD .HTML URLS TO SESSION URL
// ====================================================

const requestedPath =
    req.path;

const requestedPageLower =
    requestedPath.toLowerCase();


// ====================================================
// CHAIRPERSON
// ====================================================

if (
    requestedPageLower.startsWith(
        "/chairperson"
    ) ||
    requestedPageLower.startsWith(
        "/usermanagement"
    )
) {

    if (!user) {

        return res.redirect(
            "/login.html"
        );

    }


    if (
        user.role !== "Chairperson"
    ) {

        return res
            .status(403)
            .send(
                "Access denied."
            );

    }


    const token =
        ensureUrlSessionToken(req);


    /*
     * IMPORTANT:
     * Use requestedPath here instead of
     * the lowercase page variable.
     *
     * You have files such as
     * usermanagementIT.html,
     * so we preserve the real filename case.
     */
    const pageName =
        path.basename(
            requestedPath,
            ".html"
        );


    const queryIndex =
        req.originalUrl.indexOf("?");


    const queryString =
        queryIndex >= 0
            ? req.originalUrl.substring(
                  queryIndex
              )
            : "";


    // ------------------------------------------
    // DEFENSE SESSION
    // ------------------------------------------

    if (
        pageName.toLowerCase() ===
        "chairpersonmanuscriptdefensesession"
    ) {

        return res.redirect(
            `/defense/session/${token}${queryString}`
        );

    }


    return res.redirect(
        `/app/${encodeURIComponent(
            pageName
        )}/${token}${queryString}`
    );

}


// ====================================================
// PANELIST
// ====================================================

if (
    requestedPageLower.startsWith(
        "/panelist"
    )
) {

    if (!user) {

        return res.redirect(
            "/login.html"
        );

    }


    if (
        user.role !== "Panelist"
    ) {

        return res
            .status(403)
            .send(
                "Access denied."
            );

    }


    const token =
        ensureUrlSessionToken(req);


    const pageName =
        path.basename(
            requestedPath,
            ".html"
        );


    const queryIndex =
        req.originalUrl.indexOf("?");


    const queryString =
        queryIndex >= 0
            ? req.originalUrl.substring(
                  queryIndex
              )
            : "";


    // ------------------------------------------
    // DEFENSE SESSION
    // ------------------------------------------

    if (
        pageName.toLowerCase() ===
        "panelistmanuscriptdefensesession"
    ) {

        return res.redirect(
            `/defense/session/${token}${queryString}`
        );

    }


    return res.redirect(
        `/app/${encodeURIComponent(
            pageName
        )}/${token}${queryString}`
    );

}


// ====================================================
// STUDENT
// ====================================================

if (
    requestedPageLower.startsWith(
        "/student"
    )
) {

    if (!user) {

        return res.redirect(
            "/login.html"
        );

    }


    if (
        user.role !== "Student"
    ) {

        return res
            .status(403)
            .send(
                "Access denied."
            );

    }


    const token =
        ensureUrlSessionToken(req);


    const pageName =
        path.basename(
            requestedPath,
            ".html"
        );


    const queryIndex =
        req.originalUrl.indexOf("?");


    const queryString =
        queryIndex >= 0
            ? req.originalUrl.substring(
                  queryIndex
              )
            : "";


    return res.redirect(
        `/app/${encodeURIComponent(
            pageName
        )}/${token}${queryString}`
    );

}

  // Landing/About/etc.
  next();
});
app.get(
    "/password-reset-verification-status",
    (req, res) => {

        const passwordReset =
            req.session?.passwordReset;


        if (
            !passwordReset ||
            !passwordReset.email ||
            !passwordReset.expiresAt
        ) {

            return res.status(400).json({
                success: false,
                active: false,
                message:
                    "No active password reset verification."
            });

        }


        const expiresAt =
            Number(
                passwordReset.expiresAt
            );


        return res.json({
            success: true,
            active: true,
            verified:
                passwordReset.verified === true,
            expiresAt: expiresAt,
            expired:
                Date.now() >= expiresAt
        });

    }
);
// ============================================================
// PROTECTED PAGE THROUGH SESSION URL
//
// Examples:
//
// /app/chairpersondb/UUID
// /app/chairpersonarchive/UUID
// /app/panelistdb/UUID
// /app/studentmanuscript/UUID
// ============================================================

app.get(
    "/app/:pageName/:sessionToken",

    requireUrlSessionToken,

    (req, res) => {

        // ==========================================
        // GET CURRENT USER
        // ==========================================

        const user =
            req.session.user;


        if (!user) {

            return res.redirect(
                "/login.html"
            );

        }


        // ==========================================
        // NORMALIZE PAGE NAME
        // ==========================================

        const requestedPage =
            String(
                req.params.pageName || ""
            )
                .trim()
                .toLowerCase();


        // ==========================================
        // VALID PAGE NAME FORMAT
        // ==========================================

        if (
            !/^[a-z0-9_-]+$/.test(
                requestedPage
            )
        ) {

            return res
                .status(400)
                .send(
                    "Invalid page."
                );

        }


        // ==========================================
        // GET PAGES ALLOWED FOR THIS ROLE
        // ==========================================

        const allowedPages =
            PROTECTED_PAGES[
                user.role
            ];


        if (!allowedPages) {

            return res
                .status(403)
                .send(
                    "Access denied."
                );

        }


        // ==========================================
        // EXACT PAGE WHITELIST CHECK
        // ==========================================

        if (
            !allowedPages.has(
                requestedPage
            )
        ) {

            console.log(
                "PROTECTED PAGE ACCESS DENIED:",
                {
                    userId:
                        user.id,

                    role:
                        user.role,

                    requestedPage:
                        requestedPage,
                }
            );


            return res
                .status(403)
                .send(
                    "You do not have permission to access this page."
                );

        }


        // ==========================================
        // GET REAL HTML FILE NAME
        //
        // PAGE_FILES is needed for files such as:
        //
        // usermanagementIT.html
        // usermanagementSABM.html
        // usermanagementSPHS.html
        // usermanagementSTE.html
        // usermanagementSTHM.html
        // ==========================================

        const fileName =
            PAGE_FILES[
                requestedPage
            ] ||
            `${requestedPage}.html`;


        // ==========================================
        // BUILD SAFE FILE PATH
        // ==========================================

        const publicDirectory =
            path.join(
                __dirname,
                "public"
            );


        const filePath =
            path.join(
                publicDirectory,
                fileName
            );


        // ==========================================
        // MAKE SURE FILE EXISTS
        // ==========================================

        if (
            !fs.existsSync(
                filePath
            )
        ) {

            console.log(
                "PROTECTED PAGE NOT FOUND:",
                {
                    requestedPage,
                    fileName,
                }
            );


            return res
                .status(404)
                .send(
                    "Page not found."
                );

        }


        // ==========================================
        // SEND ALLOWED PAGE
        // ==========================================

        return res.sendFile(
            filePath
        );

    }
);
// ============================================================
// DEFENSE SESSION PAGE
//
// https://thesyncsystem.online/defense/session/UUID
// ============================================================

app.get(
    "/defense/session/:sessionToken",

    requireUrlSessionToken,

    (req, res) => {

        const user =
            req.session.user;


        // ==========================================
        // CHAIRPERSON
        // ==========================================

        if (
            user.role === "Chairperson"
        ) {

            return res.sendFile(
                path.join(
                    __dirname,
                    "public",
                    "chairpersonmanuscriptdefensesession.html"
                )
            );

        }


        // ==========================================
        // PANELIST
        // ==========================================

        if (
            user.role === "Panelist"
        ) {

            return res.sendFile(
                path.join(
                    __dirname,
                    "public",
                    "panelistmanuscriptdefensesession.html"
                )
            );

        }


        return res
            .status(403)
            .send(
                "Defense session access denied."
            );

    }
);
// ============================================================
// PUBLIC STATIC FILES
// IMPORTANT: MUST BE AFTER PAGE PROTECTION
// ============================================================

app.use(express.static(path.join(__dirname, "public")));

// ============================================================
// ARCHIVE STATIC FILES
// ============================================================

app.use(
  "/uploads/archive",
  express.static(path.join(__dirname, "uploads", "archive")),
);

// ✅ LANDING PAGE
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "landingpage.html"));
});

// ======================
// REGISTER ROUTE
// ======================
app.post("/register", async (req, res) => {
  const {
    first_name,
    middle_initial,
    last_name,
    email,
    department,
    role,
    year_level,
    block,
    password,
    confirm_password,
  } = req.body;

  if (!email.endsWith("@cstc.edu.ph")) {
    return res.json({ status: "error", message: "CSTC account only" });
  }

  if (password !== confirm_password) {
    return res.json({ status: "error", message: "Passwords do not match" });
  }
// ==========================================================
// EXISTING ACTIVE REGISTRATION CODE
// ==========================================================

const existingRegistration =
    req.session?.pendingRegistration;


const existingRegistrationEmail =
    req.session?.pendingRegistrationEmail;


if (
    existingRegistration &&
    existingRegistrationEmail &&
    existingRegistration.email === email &&
    existingRegistrationEmail === email &&
    existingRegistration.otp &&
    existingRegistration.otpExpiresAt &&
    Date.now() <
        Number(
            existingRegistration.otpExpiresAt
        )
) {

    return res.json({
        status: "success",

        existingCode: true,

        message:
            "A verification code has already been sent to your CSTC email.",

        expiresAt:
            Number(
                existingRegistration.otpExpiresAt
            )
    });

}
  const checkSql = "SELECT * FROM users WHERE email = ?";
  db.query(checkSql, [email], async (err, results) => {
    if (results.length > 0) {
      return res.json({ status: "error", message: "Email already registered" });
    }

    let accountStatus;

    switch (role) {
      case "Student":
      case "Chairperson":
        accountStatus = "approved";
        break;

      case "Panelist":
        accountStatus = "pending";
        break;

      default:
        accountStatus = "pending";
    }

    const otp = crypto.randomInt(100000, 1000000);

    const otpExpiresAt = Date.now() + 10 * 60 * 1000;

    pendingUsers[email] = {
      first_name,
      middle_initial,
      last_name,
      email,
      department,
      role,
      year_level,
      block,
      password,
      status: accountStatus,
      otp,
      otpExpiresAt,
      profile_pic: "defaultavatar.png",
    };

    const mailOptions = {
      from: `"TheSync" <${process.env.EMAIL_USER}>`,

      to: email,

      subject: "Verify your TheSync account",

      text:
        `Welcome to TheSync.\n\n` +
        `Your verification code is: ${otp}\n\n` +
        `This code will expire in 10 minutes.\n` +
        `Do not share this code with anyone.\n\n` +
        `If you did not create a TheSync account, you may ignore this email.`,

      html: `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">

            <meta
                name="viewport"
                content="width=device-width, initial-scale=1.0"
            >
        </head>

        <body
            style="
                margin: 0;
                padding: 0;
                background-color: #f4f7f5;
                font-family: Arial, Helvetica, sans-serif;
                color: #17211c;
            "
        >

            <table
                width="100%"
                cellpadding="0"
                cellspacing="0"
                border="0"
                style="
                    width: 100%;
                    background-color: #f4f7f5;
                    padding: 40px 15px;
                "
            >

                <tr>

                    <td align="center">

                        <table
                            width="100%"
                            cellpadding="0"
                            cellspacing="0"
                            border="0"
                            style="
                                width: 100%;
                                max-width: 600px;
                                background-color: #ffffff;
                                border-radius: 18px;
                                overflow: hidden;
                                border: 1px solid #e0e7e3;
                                box-shadow: 0 10px 35px rgba(16, 32, 24, 0.06);
                            "
                        >


                            <!-- HEADER -->
                            <tr>

                                <td
                                    style="
                                        background-color: #073d24;
                                        padding: 32px 40px;
                                        text-align: center;
                                    "
                                >

                                    <div
                                        style="
                                            display: inline-block;
                                            padding: 8px 14px;
                                            margin-bottom: 12px;
                                            border-radius: 8px;
                                            background-color: #ffffff;
                                            color: #073d24;
                                            font-size: 20px;
                                            font-weight: 800;
                                            letter-spacing: -0.5px;
                                        "
                                    >
                                        TheSync
                                    </div>

                                    <div
                                        style="
                                            color: rgba(255, 255, 255, 0.65);
                                            font-size: 12px;
                                            letter-spacing: 0.5px;
                                        "
                                    >
                                        Research Defense System
                                    </div>

                                </td>

                            </tr>


                            <!-- CONTENT -->
                            <tr>

                                <td
                                    style="
                                        padding: 42px 45px 20px;
                                        text-align: center;
                                    "
                                >

                                    <div
                                        style="
                                            margin-bottom: 12px;
                                            color: #00843d;
                                            font-size: 11px;
                                            font-weight: 700;
                                            letter-spacing: 1.5px;
                                            text-transform: uppercase;
                                        "
                                    >
                                        Account Verification
                                    </div>


                                    <h1
                                        style="
                                            margin: 0 0 14px;
                                            color: #17211c;
                                            font-size: 27px;
                                            line-height: 1.3;
                                        "
                                    >
                                        Verify your email address
                                    </h1>


                                    <p
                                        style="
                                            margin: 0 auto;
                                            max-width: 470px;
                                            color: #68736d;
                                            font-size: 14px;
                                            line-height: 1.8;
                                        "
                                    >
                                        Use the verification code below to
                                        complete your registration and activate
                                        your TheSync account.
                                    </p>

                                </td>

                            </tr>


                            <!-- OTP -->
                            <tr>

                                <td
                                    style="
                                        padding: 15px 45px 25px;
                                    "
                                >

                                    <div
                                        style="
                                            padding: 25px;
                                            border: 1px solid #dce5e0;
                                            border-radius: 14px;
                                            background-color: #f7faf8;
                                            text-align: center;
                                        "
                                    >

                                        <div
                                            style="
                                                margin-bottom: 8px;
                                                color: #87918c;
                                                font-size: 10px;
                                                font-weight: 700;
                                                letter-spacing: 1.5px;
                                                text-transform: uppercase;
                                            "
                                        >
                                            Verification Code
                                        </div>


                                        <div
                                            style="
                                                color: #00843d;
                                                font-size: 36px;
                                                font-weight: 800;
                                                letter-spacing: 8px;
                                            "
                                        >
                                            ${otp}
                                        </div>

                                    </div>

                                </td>

                            </tr>


                            <!-- EXPIRATION -->
                            <tr>

                                <td
                                    style="
                                        padding: 0 45px 35px;
                                        text-align: center;
                                    "
                                >

                                    <p
                                        style="
                                            margin: 0 0 10px;
                                            color: #68736d;
                                            font-size: 13px;
                                            line-height: 1.7;
                                        "
                                    >
                                        Please do not share this verification
                                        code with anyone.
                                    </p>


                                    <p
                                        style="
                                            margin: 0;
                                            color: #17211c;
                                            font-size: 13px;
                                        "
                                    >
                                        <strong>Note:</strong>
                                        This code will expire in
                                        <strong style="color: #00843d;">
                                            10 minutes
                                        </strong>.
                                    </p>

                                </td>

                            </tr>


                            <!-- SECURITY NOTICE -->
                            <tr>

                                <td
                                    style="
                                        padding: 0 45px 38px;
                                    "
                                >

                                    <div
                                        style="
                                            padding: 18px 20px;
                                            border-radius: 12px;
                                            background-color: #edf8f2;
                                            text-align: left;
                                        "
                                    >

                                        <div
                                            style="
                                                margin-bottom: 5px;
                                                color: #073d24;
                                                font-size: 12px;
                                                font-weight: 700;
                                            "
                                        >
                                            Didn't create this account?
                                        </div>


                                        <div
                                            style="
                                                color: #68736d;
                                                font-size: 11px;
                                                line-height: 1.6;
                                            "
                                        >
                                            If you did not attempt to register
                                            for TheSync, you can safely ignore
                                            this email.
                                        </div>

                                    </div>

                                </td>

                            </tr>


                            <!-- FOOTER -->
                            <tr>

                                <td
                                    style="
                                        padding: 25px 40px;
                                        border-top: 1px solid #e7ece9;
                                        background-color: #fafcfb;
                                        text-align: center;
                                    "
                                >

                                    <div
                                        style="
                                            margin-bottom: 7px;
                                            color: #073d24;
                                            font-size: 14px;
                                            font-weight: 700;
                                        "
                                    >
                                        TheSync
                                    </div>


                                    <div
                                        style="
                                            margin-bottom: 10px;
                                            color: #8a948f;
                                            font-size: 10px;
                                            line-height: 1.6;
                                        "
                                    >
                                        Research Defense Documentation
                                        and Evaluation System
                                    </div>


                                    <div
                                        style="
                                            color: #a0aaa4;
                                            font-size: 9px;
                                            line-height: 1.6;
                                        "
                                    >
                                        College of Sciences, Technology
                                        and Communication, Inc.
                                        <br>
                                        CSTC Sariaya
                                    </div>

                                </td>

                            </tr>

                        </table>


                        <div
                            style="
                                margin-top: 18px;
                                color: #9ca6a1;
                                font-size: 9px;
                                text-align: center;
                            "
                        >
                            This is an automated message from TheSync.
                            Please do not reply to this email.
                        </div>

                    </td>

                </tr>

            </table>

        </body>
        </html>
    `,
    };

    transporter.sendMail(mailOptions, (error) => {
      if (error) {
        console.error("VERIFICATION EMAIL ERROR:", error);

        delete pendingUsers[email];

        return res.json({
          status: "error",
          message: "Failed to send verification code. Please try again.",
        });
      }

      // ==========================================
      // SAVE EMAIL IN REGISTRATION SESSION
      // ==========================================

      // ==========================================
      // SAVE PENDING REGISTRATION IN SESSION
      // ==========================================

      req.session.pendingRegistrationEmail = email;

      req.session.pendingRegistration = {
        first_name: first_name,

        middle_initial: middle_initial,

        last_name: last_name,

        email: email,

        department: department,

        role: role,

        year_level: year_level || null,

        block: block || null,

        password: password,

        status: accountStatus,

        otp: otp,

        otpExpiresAt: otpExpiresAt,

        profile_pic: "defaultavatar.png",
      };

      console.log("REGISTRATION SESSION BEFORE SAVE:", {
        sessionId: req.sessionID,

        email: req.session.pendingRegistrationEmail,

        hasPendingRegistration: !!req.session.pendingRegistration,

        expiresAt: req.session.pendingRegistration.otpExpiresAt,
      });

      req.session.save((sessionError) => {
        if (sessionError) {
          console.error("REGISTRATION SESSION SAVE ERROR:", sessionError);

          delete pendingUsers[email];

          return res.status(500).json({
            status: "error",

            message:
              "Unable to start the verification session. Please register again.",
          });
        }

        console.log("REGISTRATION SESSION SAVED:", {
          sessionId: req.sessionID,

          email: req.session.pendingRegistrationEmail,
        });

        return res.json({
          status: "success",

          message: "A verification code has been sent to your CSTC email.",

          expiresAt: otpExpiresAt,
        });
      });
    });
  });
});
// ============================================================
// REGISTRATION VERIFICATION STATUS
// ============================================================

// ============================================================
// REGISTRATION VERIFICATION STATUS
// ============================================================

app.get("/registration-verification-status", (req, res) => {
  const email = req.session?.pendingRegistrationEmail;

  const pendingRegistration = req.session?.pendingRegistration;

  console.log("REGISTRATION VERIFICATION STATUS:", {
    sessionId: req.sessionID,

    email: email || null,

    hasPendingRegistration: !!pendingRegistration,
  });

  // ==========================================
  // NO REGISTRATION SESSION
  // ==========================================

  if (!email || !pendingRegistration) {
    return res.status(401).json({
      success: false,

      active: false,

      message: "No registration verification session found.",
    });
  }

  // ==========================================
  // INVALID SESSION DATA
  // ==========================================

  if (pendingRegistration.email !== email) {
    delete req.session.pendingRegistrationEmail;

    delete req.session.pendingRegistration;

    return res.status(401).json({
      success: false,

      active: false,

      message: "Invalid registration verification session.",
    });
  }

  // ==========================================
  // RETURN REAL SERVER EXPIRATION
  // ==========================================

  return res.json({
    success: true,

    active: true,

    expiresAt: pendingRegistration.otpExpiresAt,

    expired: Date.now() >= Number(pendingRegistration.otpExpiresAt),
  });
});
// ============================================================
// RESEND REGISTRATION VERIFICATION CODE
// ============================================================

app.post("/resend-registration-code", async (req, res) => {
  try {
    const email = req.session?.pendingRegistrationEmail;

    const pendingUser = req.session?.pendingRegistration;

    // ==========================================
    // CHECK REGISTRATION SESSION
    // ==========================================

    if (!email || !pendingUser) {
      return res.status(400).json({
        status: "error",

        message:
          "Your registration session has expired. Please register again.",
      });
    }

    // ==========================================
    // MAKE SURE SESSION EMAIL MATCHES
    // ==========================================

    if (pendingUser.email !== email) {
      return res.status(400).json({
        status: "error",

        message: "Invalid registration session.",
      });
    }
// ==========================================================
// DO NOT RESEND WHILE CURRENT CODE IS STILL ACTIVE
// ==========================================================

if (
    pendingUser.otpExpiresAt &&
    Date.now() <
        Number(
            pendingUser.otpExpiresAt
        )
) {

    return res.status(429).json({
        status: "error",

        message:
            "Your current verification code is still active.",

        expiresAt:
            Number(
                pendingUser.otpExpiresAt
            )
    });

}
    // ==========================================
    // GENERATE NEW OTP
    // ==========================================

    const newOtp = crypto.randomInt(100000, 1000000);

    const newExpiresAt = Date.now() + 10 * 60 * 1000;

    // ==========================================
    // SEND NEW CODE
    // ==========================================

    const mailOptions = {
      from: `"TheSync" <${process.env.EMAIL_USER}>`,

      to: email,

      subject: "Your new TheSync verification code",

      text:
        `Your new TheSync verification code is: ${newOtp}\n\n` +
        `This code will expire in 10 minutes.\n\n` +
        `Do not share this code with anyone.`,

      html: `
                    <!DOCTYPE html>

                    <html>

                    <head>

                        <meta charset="UTF-8">

                        <meta
                            name="viewport"
                            content="width=device-width, initial-scale=1.0"
                        >

                    </head>


                    <body
                        style="
                            margin: 0;
                            padding: 0;
                            background: #f4f7f5;
                            font-family: Arial, Helvetica, sans-serif;
                            color: #17211c;
                        "
                    >

                        <table
                            width="100%"
                            cellpadding="0"
                            cellspacing="0"
                            border="0"
                            style="
                                padding: 40px 15px;
                                background: #f4f7f5;
                            "
                        >

                            <tr>

                                <td align="center">

                                    <table
                                        width="100%"
                                        cellpadding="0"
                                        cellspacing="0"
                                        border="0"
                                        style="
                                            max-width: 600px;
                                            overflow: hidden;
                                            border: 1px solid #e0e7e3;
                                            border-radius: 18px;
                                            background: #ffffff;
                                        "
                                    >

                                        <tr>

                                            <td
                                                style="
                                                    padding: 30px;
                                                    background: #073d24;
                                                    color: #ffffff;
                                                    text-align: center;
                                                "
                                            >

                                                <div
                                                    style="
                                                        font-size: 22px;
                                                        font-weight: 800;
                                                    "
                                                >
                                                    TheSync
                                                </div>

                                                <div
                                                    style="
                                                        margin-top: 5px;
                                                        color: rgba(255,255,255,.65);
                                                        font-size: 11px;
                                                    "
                                                >
                                                    Research Defense System
                                                </div>

                                            </td>

                                        </tr>


                                        <tr>

                                            <td
                                                style="
                                                    padding: 40px 45px;
                                                    text-align: center;
                                                "
                                            >

                                                <div
                                                    style="
                                                        margin-bottom: 10px;
                                                        color: #00843d;
                                                        font-size: 11px;
                                                        font-weight: 700;
                                                        letter-spacing: 1.5px;
                                                        text-transform: uppercase;
                                                    "
                                                >
                                                    New Verification Code
                                                </div>


                                                <h2
                                                    style="
                                                        margin: 0 0 15px;
                                                        color: #17211c;
                                                    "
                                                >
                                                    Verify your email address
                                                </h2>


                                                <p
                                                    style="
                                                        margin-bottom: 25px;
                                                        color: #68736d;
                                                        font-size: 14px;
                                                        line-height: 1.7;
                                                    "
                                                >
                                                    You requested a new
                                                    verification code for
                                                    your TheSync account.
                                                </p>


                                                <div
                                                    style="
                                                        padding: 24px;
                                                        border: 1px solid #dce5e0;
                                                        border-radius: 14px;
                                                        background: #f7faf8;
                                                    "
                                                >

                                                    <div
                                                        style="
                                                            margin-bottom: 8px;
                                                            color: #87918c;
                                                            font-size: 10px;
                                                            font-weight: 700;
                                                            letter-spacing: 1.5px;
                                                            text-transform: uppercase;
                                                        "
                                                    >
                                                        Verification Code
                                                    </div>


                                                    <div
                                                        style="
                                                            color: #00843d;
                                                            font-size: 36px;
                                                            font-weight: 800;
                                                            letter-spacing: 8px;
                                                        "
                                                    >
                                                        ${newOtp}
                                                    </div>

                                                </div>


                                                <p
                                                    style="
                                                        margin-top: 24px;
                                                        color: #68736d;
                                                        font-size: 12px;
                                                    "
                                                >
                                                    This code will expire
                                                    in 10 minutes.
                                                </p>

                                            </td>

                                        </tr>

                                    </table>

                                </td>

                            </tr>

                        </table>

                    </body>

                    </html>
                `,
    };

    await transporter.sendMail(mailOptions);

    // ==========================================
    // ONLY REPLACE OTP AFTER EMAIL SUCCESS
    // ==========================================

    req.session.pendingRegistration.otp = newOtp;

    req.session.pendingRegistration.otpExpiresAt = newExpiresAt;

    await new Promise((resolve, reject) => {
      req.session.save((sessionError) => {
        if (sessionError) {
          return reject(sessionError);
        }

        resolve();
      });
    });

    console.log("REGISTRATION CODE RESENT:", {
      email,
      expiresAt: newExpiresAt,
    });

    return res.json({
      status: "success",

      message: "A new verification code has been sent.",

      expiresAt: newExpiresAt,
    });
  } catch (error) {
    console.error("RESEND REGISTRATION CODE ERROR:", error);

    return res.status(500).json({
      status: "error",

      message: "Unable to resend the verification code. Please try again.",
    });
  }
});
// ======================
// LOGIN ROUTE
// ======================

const NOT_APPROVED_MSG =
  "Your account is not yet approved by the Chairperson.";


app.post("/login", (req, res) => {

  const {
    email,
    password
  } = req.body;


  const sql =
    "SELECT * FROM users WHERE email = ?";


  db.query(
    sql,
    [email],
    async (err, results) => {

      if (err) {

        console.error(
          "LOGIN DATABASE ERROR:",
          err
        );

        return res.json({
          success: false,
          message: "Database error.",
        });

      }


      // ==========================================
      // CHECK IF EMAIL EXISTS
      // ==========================================

      if (results.length === 0) {

        return res.json({
          success: false,
          message: "Email does not exist.",
        });

      }


      const user =
        results[0];


      // ==========================================
      // CHECK PASSWORD
      // ==========================================

      const match =
        await bcrypt.compare(
          password,
          user.password
        );


      if (!match) {

        return res.json({
          success: false,
          message: "Incorrect password.",
        });

      }


 // ==========================================
// CHECK ACCOUNT APPROVAL
// ==========================================

if (
    user.role !== "Chairperson" &&
    user.status !== "approved"
) {

    return res.json({
        success: false,
        message: NOT_APPROVED_MSG,
        type: "not_approved"
    });

}


// ==========================================
// REGENERATE SESSION AFTER SUCCESSFUL LOGIN
// ==========================================

req.session.regenerate(
    (regenerateError) => {

        if (regenerateError) {

            console.error(
                "SESSION REGENERATE ERROR:",
                regenerateError
            );

            return res.status(500).json({
                success: false,
                message:
                    "Unable to create secure session."
            });

        }


        // ==========================================
        // SAVE USER IN NEW EXPRESS SESSION
        // ==========================================

        req.session.user = {

            id:
                user.id,

            email:
                user.email,

            role:
                user.role,

            name:
                user.first_name,

            department:
                user.department

        };


        // ==========================================
        // CREATE RANDOM URL SESSION TOKEN
        // ==========================================

        req.session.urlSessionToken =
            crypto.randomUUID();


        // ==========================================
        // CREATE DASHBOARD REDIRECT
        // ==========================================

        const redirect =
            getDashboardRedirect(req);


        // ==========================================
        // SAVE NEW SESSION
        // ==========================================

        req.session.save(
            (sessionError) => {

                if (sessionError) {

                    console.error(
                        "SESSION SAVE ERROR:",
                        sessionError
                    );

                    return res.status(500).json({
                        success: false,
                        message:
                            "Unable to start your session."
                    });

                }


                console.log(
                    "LOGIN SESSION CREATED:",
                    {
                        userId:
                            req.session.user.id,

                        role:
                            req.session.user.role,

                        urlSessionToken:
                            req.session.urlSessionToken
                    }
                );


                return res.json({

                    success: true,

                    redirect:
                        redirect

                });

            }
        );

    }
);

    }
  );

});


// ==========================================
// CURRENT LOGIN SESSION
// ==========================================

app.get(
  "/session-status",
  (req, res) => {

    // ==========================================
    // NOT LOGGED IN
    // ==========================================

    if (
      !req.session ||
      !req.session.user
    ) {

      return res.json({

        loggedIn: false,

      });

    }


    // ==========================================
    // MAKE SURE URL SESSION TOKEN EXISTS
    // ==========================================

    const sessionToken =
      ensureUrlSessionToken(req);


    // ==========================================
    // RETURN SESSION INFORMATION
    // ==========================================

    return res.json({

      loggedIn: true,

      role:
        req.session.user.role,

      sessionToken:
        sessionToken,

      redirect:
        getDashboardRedirect(req),

    });

  }
);


// ==========================================
// REQUIRE LOGIN
// ==========================================

function isLoggedIn(
  req,
  res,
  next
) {

  if (
    !req.session ||
    !req.session.user
  ) {

    return res.redirect(
      "/login.html"
    );

  }


  next();

}

// ==========================================
// LOGOUT
// ==========================================

app.get("/logout", (req, res) => {
  if (!req.session) {
    return res.redirect("/login.html");
  }

  req.session.destroy((error) => {
    if (error) {
      console.error("LOGOUT ERROR:", error);

      return res.status(500).send("Logout failed.");
    }

    res.clearCookie("connect.sid", {
      path: "/",
    });

    res.set({
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",

      Pragma: "no-cache",

      Expires: "0",
    });

    return res.redirect("/login.html");
  });
});

function requireLogin(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.redirect("/login.html");
  }

  next();
}
async function verifyChairpersonGroupAccess(req, groupId) {
  try {
    if (!req.session.user || req.session.user.role !== "Chairperson") {
      return false;
    }

    const [rows] = await db.promise().query(
      `
                SELECT
                    group_id,
                    department
                FROM \`groups\`
                WHERE group_id = ?
                LIMIT 1
                `,
      [groupId],
    );

    if (!rows.length) {
      return false;
    }

    const group = rows[0];

    const chairpersonDepartment = String(req.session.user.department || "")
      .trim()
      .toUpperCase();

    const groupDepartment = String(group.department || "")
      .trim()
      .toUpperCase();

    if (chairpersonDepartment === "RD") {
      return true;
    }

    return chairpersonDepartment === groupDepartment;
  } catch (error) {
    console.error("VERIFY CHAIRPERSON GROUP ACCESS ERROR:", error);

    return false;
  }
}
async function requireChairpersonGroupAccess(req, res, next) {
  try {
    if (!req.session || !req.session.user) {
      return res.status(401).json({
        success: false,
        message: "You must be logged in.",
      });
    }

    if (req.session.user.role !== "Chairperson") {
      return res.status(403).json({
        success: false,
        message: "Chairperson access only.",
      });
    }

    const rawGroupId =
      req.params.groupId || req.body.groupId || req.query.groupId;

    const groupId = Number(rawGroupId);

    if (!Number.isInteger(groupId) || groupId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID.",
      });
    }

    const allowed = await verifyChairpersonGroupAccess(req, groupId);

    if (!allowed) {
      /*
       * If Multer already accepted a file,
       * remove it before rejecting request.
       */
      if (req.file && req.file.path) {
        fs.unlink(req.file.path, () => {});
      }

      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this research group.",
      });
    }

    req.authorizedGroupId = groupId;

    next();
  } catch (error) {
    console.error("CHAIRPERSON GROUP ACCESS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify group access.",
    });
  }
}
async function requireChairpersonManuscriptAccess(req, res, next) {
  try {
    if (!req.session || !req.session.user) {
      return res.status(401).json({
        success: false,
        message: "You must be logged in.",
      });
    }

    if (req.session.user.role !== "Chairperson") {
      return res.status(403).json({
        success: false,
        message: "Chairperson access only.",
      });
    }

    const rawManuscriptId = req.params.id || req.body.manuscript_id;

    const manuscriptId = Number(rawManuscriptId);

    if (!Number.isInteger(manuscriptId) || manuscriptId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid manuscript ID.",
      });
    }

    const [rows] = await db.promise().query(
      `
                SELECT
                    m.manuscript_id,
                    m.group_id,
                    m.file_name,
                    m.google_doc_id,

                    g.department

                FROM manuscripts m

                INNER JOIN \`groups\` g
                    ON g.group_id =
                       m.group_id

                WHERE
                    m.manuscript_id = ?

                LIMIT 1
                `,
      [manuscriptId],
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Manuscript not found.",
      });
    }

    const manuscript = rows[0];

    const allowed = await verifyChairpersonGroupAccess(
      req,
      manuscript.group_id,
    );

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to modify this manuscript.",
      });
    }

    req.authorizedManuscript = manuscript;

    next();
  } catch (error) {
    console.error("CHAIRPERSON MANUSCRIPT ACCESS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify manuscript access.",
    });
  }
}
// ============================================================
// FORGOT PASSWORD
// ============================================================

app.post(
    "/forgot-password",
    async (req, res) => {

        try {

            const email =
                String(
                    req.body?.email || ""
                )
                    .trim()
                    .toLowerCase();


            if (!email) {

                return res.status(400).json({
                    status: "error",
                    message:
                        "Please enter your email address."
                });

            }


            // ==================================================
            // CHECK IF AN ACTIVE CODE ALREADY EXISTS
            // ==================================================

            const existingReset =
                req.session?.passwordReset;


            if (
                existingReset &&
                existingReset.email === email &&
                existingReset.code &&
                existingReset.expiresAt &&
                Date.now() <
                    Number(
                        existingReset.expiresAt
                    ) &&
                existingReset.verified !== true
            ) {

                return res.json({
                    status: "success",

                    existingCode: true,

                    message:
                        "A password reset code has already been sent to your email.",

                    expiresAt:
                        Number(
                            existingReset.expiresAt
                        )
                });

            }


            // ==================================================
            // CHECK EMAIL IN DATABASE
            // ==================================================

            const [users] =
                await db.promise().query(
                    `
                    SELECT id, email
                    FROM users
                    WHERE email = ?
                    LIMIT 1
                    `,
                    [
                        email
                    ]
                );


            if (
                users.length === 0
            ) {

                return res.status(404).json({
                    status: "error",
                    message:
                        "Email not found"
                });

            }


            // ==================================================
            // CREATE NEW OTP
            // ==================================================

            const resetCode =
                crypto
                    .randomInt(
                        100000,
                        1000000
                    )
                    .toString();


            const expiresAt =
                Date.now() +
                10 * 60 * 1000;


            // ==================================================
            // EMAIL
            // ==================================================

            const mailOptions = {

                from:
                    `"TheSync" <${process.env.EMAIL_USER}>`,

                to:
                    email,

                subject:
                    "Reset your TheSync password",

                text:
                    `Password Reset Request\n\n` +
                    `Your password reset code is: ${resetCode}\n\n` +
                    `This code will expire in 10 minutes.\n` +
                    `Do not share this code with anyone.\n\n` +
                    `If you did not request a password reset, you may safely ignore this email.`,

                html: `
                    <!DOCTYPE html>
                    <html lang="en">

                    <head>
                        <meta charset="UTF-8">

                        <meta
                            name="viewport"
                            content="width=device-width, initial-scale=1.0"
                        >

                        <title>
                            TheSync Password Reset
                        </title>
                    </head>

                    <body
                        style="
                            margin: 0;
                            padding: 0;
                            background-color: #f4f7f5;
                            font-family: Arial, Helvetica, sans-serif;
                            color: #17211c;
                        "
                    >

                        <table
                            width="100%"
                            cellpadding="0"
                            cellspacing="0"
                            border="0"
                            style="
                                width: 100%;
                                background-color: #f4f7f5;
                                padding: 40px 15px;
                            "
                        >

                            <tr>

                                <td align="center">

                                    <table
                                        width="100%"
                                        cellpadding="0"
                                        cellspacing="0"
                                        border="0"
                                        style="
                                            width: 100%;
                                            max-width: 600px;
                                            background-color: #ffffff;
                                            border-radius: 18px;
                                            overflow: hidden;
                                            border: 1px solid #e0e7e3;
                                        "
                                    >

                                        <tr>

                                            <td
                                                style="
                                                    padding: 32px 40px;
                                                    background-color: #073d24;
                                                    text-align: center;
                                                "
                                            >

                                                <div
                                                    style="
                                                        display: inline-block;
                                                        padding: 8px 14px;
                                                        margin-bottom: 12px;
                                                        border-radius: 8px;
                                                        background-color: #ffffff;
                                                        color: #073d24;
                                                        font-size: 20px;
                                                        font-weight: 800;
                                                    "
                                                >
                                                    TheSync
                                                </div>

                                                <div
                                                    style="
                                                        color: rgba(255,255,255,.65);
                                                        font-size: 12px;
                                                    "
                                                >
                                                    Research Defense System
                                                </div>

                                            </td>

                                        </tr>


                                        <tr>

                                            <td
                                                style="
                                                    padding: 42px 45px;
                                                    text-align: center;
                                                "
                                            >

                                                <div
                                                    style="
                                                        margin-bottom: 12px;
                                                        color: #00843d;
                                                        font-size: 11px;
                                                        font-weight: 700;
                                                        letter-spacing: 1.5px;
                                                        text-transform: uppercase;
                                                    "
                                                >
                                                    Password Recovery
                                                </div>


                                                <h1
                                                    style="
                                                        margin: 0 0 14px;
                                                        color: #17211c;
                                                        font-size: 27px;
                                                    "
                                                >
                                                    Reset your password
                                                </h1>


                                                <p
                                                    style="
                                                        color: #68736d;
                                                        font-size: 14px;
                                                        line-height: 1.8;
                                                    "
                                                >
                                                    Enter the verification
                                                    code below to continue.
                                                </p>


                                                <div
                                                    style="
                                                        margin-top: 25px;
                                                        padding: 25px;
                                                        border: 1px solid #dce5e0;
                                                        border-radius: 14px;
                                                        background-color: #f7faf8;
                                                    "
                                                >

                                                    <div
                                                        style="
                                                            margin-bottom: 8px;
                                                            color: #87918c;
                                                            font-size: 10px;
                                                            font-weight: 700;
                                                            letter-spacing: 1.5px;
                                                            text-transform: uppercase;
                                                        "
                                                    >
                                                        Password Reset Code
                                                    </div>


                                                    <div
                                                        style="
                                                            color: #00843d;
                                                            font-size: 36px;
                                                            font-weight: 800;
                                                            letter-spacing: 8px;
                                                        "
                                                    >
                                                        ${resetCode}
                                                    </div>

                                                </div>


                                                <p
                                                    style="
                                                        margin-top: 24px;
                                                        color: #68736d;
                                                        font-size: 13px;
                                                    "
                                                >
                                                    This code will expire in
                                                    <strong>
                                                        10 minutes
                                                    </strong>.
                                                </p>

                                            </td>

                                        </tr>

                                    </table>

                                </td>

                            </tr>

                        </table>

                    </body>

                    </html>
                `
            };


            // ==================================================
            // SEND EMAIL FIRST
            // ==================================================

            await transporter.sendMail(
                mailOptions
            );


            // ==================================================
            // SAVE PASSWORD RESET IN SESSION
            // ==================================================

            req.session.passwordReset = {

                email:
                    email,

                code:
                    resetCode,

                expiresAt:
                    expiresAt,

                verified:
                    false

            };


            await new Promise(
                (
                    resolve,
                    reject
                ) => {

                    req.session.save(
                        (
                            sessionError
                        ) => {

                            if (
                                sessionError
                            ) {

                                return reject(
                                    sessionError
                                );

                            }


                            resolve();

                        }
                    );

                }
            );


            console.log(
                "PASSWORD RESET CODE SENT:",
                {
                    email:
                        email,

                    expiresAt:
                        expiresAt
                }
            );


            return res.json({
                status: "success",

                existingCode: false,

                message:
                    "Password reset code sent to your email.",

                expiresAt:
                    expiresAt
            });

        }

        catch (error) {

            console.error(
                "FORGOT PASSWORD ERROR:",
                error
            );


            return res.status(500).json({
                status: "error",

                message:
                    "Failed to send password reset code. Please try again."
            });

        }

    }
);

// ============================================================
// VERIFY PASSWORD RESET CODE
// ============================================================

app.post(
    "/verify-reset-code",
    async (req, res) => {

        try {

            const emailCode =
                String(
                    req.body?.email_code || ""
                )
                    .trim();


            const passwordReset =
                req.session?.passwordReset;


            // ==================================================
            // NO RESET SESSION
            // ==================================================

            if (
                !passwordReset ||
                !passwordReset.email ||
                !passwordReset.code ||
                !passwordReset.expiresAt
            ) {

                return res.status(400).json({
                    status: "error",
                    message:
                        "No active code"
                });

            }


            // ==================================================
            // CHECK EXPIRATION
            // ==================================================

            if (
                Date.now() >=
                Number(
                    passwordReset.expiresAt
                )
            ) {

                return res.status(400).json({
                    status: "error",

                    message:
                        "Code expired. Please request a new one."
                });

            }


            // ==================================================
            // CHECK CODE
            // ==================================================

            if (
                emailCode !==
                String(
                    passwordReset.code
                )
            ) {

                return res.status(400).json({
                    status: "error",

                    message:
                        "Wrong code, double check your email"
                });

            }


            // ==================================================
            // MARK AS VERIFIED
            // ==================================================

            req.session.passwordReset.verified =
                true;


            await new Promise(
                (
                    resolve,
                    reject
                ) => {

                    req.session.save(
                        (
                            sessionError
                        ) => {

                            if (
                                sessionError
                            ) {

                                return reject(
                                    sessionError
                                );

                            }


                            resolve();

                        }
                    );

                }
            );


            return res.json({
                status: "success",
                message:
                    "Code verified"
            });

        }

        catch (error) {

            console.error(
                "VERIFY RESET CODE ERROR:",
                error
            );


            return res.status(500).json({
                status: "error",
                message:
                    "Unable to verify the code."
            });

        }

    }
);

// ============================================================
// UPDATE PASSWORD
// ============================================================

app.post(
    "/update-password",
    async (req, res) => {

        try {

            const {
                new_password,
                confirm_password
            } =
                req.body;


            const passwordReset =
                req.session?.passwordReset;


            // ==================================================
            // MUST HAVE VERIFIED RESET SESSION
            // ==================================================

            if (
                !passwordReset ||
                !passwordReset.email ||
                passwordReset.verified !== true
            ) {

                return res.status(403).json({
                    status: "error",

                    message:
                        "Password reset verification is required."
                });

            }


            // ==================================================
            // PASSWORD MATCH
            // ==================================================

            if (
                new_password !==
                confirm_password
            ) {

                return res.status(400).json({
                    status: "error",

                    message:
                        "Passwords do not match"
                });

            }


            // ==================================================
            // VALIDATE PASSWORD
            // ==================================================

            if (
                !new_password ||
                new_password.length < 8
            ) {

                return res.status(400).json({
                    status: "error",

                    message:
                        "Password must contain at least 8 characters."
                });

            }


            const hashedPassword =
                await bcrypt.hash(
                    new_password,
                    10
                );


            // ==================================================
            // UPDATE USER
            // ==================================================

            await db.promise().query(
                `
                UPDATE users
                SET password = ?
                WHERE email = ?
                `,
                [
                    hashedPassword,
                    passwordReset.email
                ]
            );


            // ==================================================
            // REMOVE PASSWORD RESET SESSION
            // ==================================================

            delete req.session.passwordReset;


            await new Promise(
                (
                    resolve,
                    reject
                ) => {

                    req.session.save(
                        (
                            sessionError
                        ) => {

                            if (
                                sessionError
                            ) {

                                return reject(
                                    sessionError
                                );

                            }


                            resolve();

                        }
                    );

                }
            );


            return res.json({
                status: "success",

                message:
                    "Password updated successfully!"
            });

        }

        catch (error) {

            console.error(
                "UPDATE PASSWORD ERROR:",
                error
            );


            return res.status(500).json({
                status: "error",

                message:
                    "Password update failed"
            });

        }

    }
);

// ============================================================
// CHAIRPERSON DASHBOARD / DEFENSE SCHEDULE
// ============================================================


// ============================================================
// SCHEDULE HELPERS
// ============================================================

function isValidScheduleDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const parts = value
    .split("-")
    .map(Number);

  const year = parts[0];
  const month = parts[1];
  const day = parts[2];

  const testDate =
    new Date(
      Date.UTC(
        year,
        month - 1,
        day
      )
    );

  return (
    testDate.getUTCFullYear() === year &&
    testDate.getUTCMonth() ===
      month - 1 &&
    testDate.getUTCDate() === day
  );
}
function isValidScheduleRange(
  startDate,
  endDate
) {
  if (
    !isValidScheduleDate(startDate) ||
    !isValidScheduleDate(endDate)
  ) {
    return false;
  }

  return startDate <= endDate;
}

// ============================================================
// GET TODAY IN PHILIPPINES
// FORMAT: YYYY-MM-DD
// ============================================================

function getTodayInPhilippines() {
  const formatter =
    new Intl.DateTimeFormat(
      "en-US",
      {
        timeZone: "Asia/Manila",

        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }
    );

  const parts =
    formatter.formatToParts(
      new Date()
    );

  const year =
    parts.find(
      (part) =>
        part.type === "year"
    )?.value;

  const month =
    parts.find(
      (part) =>
        part.type === "month"
    )?.value;

  const day =
    parts.find(
      (part) =>
        part.type === "day"
    )?.value;

  return `${year}-${month}-${day}`;
}


// ============================================================
// FIND IF DATE IS ALREADY USED
//
// excludeId:
// null = Add Activity
// id   = Edit Activity, ignore itself
// ============================================================

function findScheduleConflict(
  startDate,
  endDate,
  excludeId,
  callback
) {
  let sql = `
    SELECT
      id,
      activity_name,
      department,

      DATE_FORMAT(
        start_date,
        '%Y-%m-%d'
      ) AS start_date,

      DATE_FORMAT(
        end_date,
        '%Y-%m-%d'
      ) AS end_date,

      \`time\`

    FROM defense_schedule

    WHERE
      start_date <= ?
      AND end_date >= ?
  `;

  const params = [
    endDate,
    startDate
  ];


  if (excludeId) {
    sql += `
      AND id <> ?
    `;

    params.push(
      excludeId
    );
  }


  sql += `
    LIMIT 1
  `;


  db.query(
    sql,
    params,
    callback
  );
}


// ============================================================
// GET DASHBOARD ACTIVITIES
// ============================================================

app.get(
  "/dashboard/all",
  isLoggedIn,
  (req, res) => {

    if (
      req.session.user.role !==
      "Chairperson"
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message:
            "Chairperson access only.",
        });
    }


    const userDepartment =
      req.session.user.department;


    let sql;

    let params = [];


    // ==========================================
    // RESEARCH DEPARTMENT
    // CAN SEE ALL ACTIVITIES
    // ==========================================

    if (
      userDepartment === "RD"
    ) {
   sql = `
  SELECT
    id,
    activity_name,
    department,
    research_group_count,

    DATE_FORMAT(
      start_date,
      '%Y-%m-%d'
    ) AS start_date,

    DATE_FORMAT(
      end_date,
      '%Y-%m-%d'
    ) AS end_date,

    \`time\`,
    panelists,
    created_by

  FROM defense_schedule

  ORDER BY
    start_date ASC,
    id ASC
`;
    }

    // ==========================================
    // DEPARTMENT CHAIRPERSON
    // ONLY THEIR DEPARTMENT
    // ==========================================

    else {
   sql = `
  SELECT
    id,
    activity_name,
    department,
    research_group_count,

    DATE_FORMAT(
      start_date,
      '%Y-%m-%d'
    ) AS start_date,

    DATE_FORMAT(
      end_date,
      '%Y-%m-%d'
    ) AS end_date,

    \`time\`,
    panelists,
    created_by

  FROM defense_schedule

  WHERE department = ?

  ORDER BY
    start_date ASC,
    id ASC
`;

      params = [
        userDepartment
      ];
    }


    db.query(
      sql,
      params,
      (err, results) => {

        if (err) {
          console.error(
            "DASHBOARD ACTIVITIES ERROR:",
            err
          );

          return res
            .status(500)
            .json({
              success: false,
              message:
                "Unable to load activities.",
            });
        }


        return res.json({
          success: true,

          currentDepartment:
            userDepartment,

          data:
            results,
        });
      }
    );
  }
);


// ============================================================
// CALENDAR AVAILABILITY
//
// EXAMPLES:
//
// /dashboard/calendar?month=2026-09
//
// Edit:
// /dashboard/calendar?month=2026-09&excludeId=10
//
// This reads ALL departments because your rule is:
// ONE activity = whole date unavailable.
// ============================================================

app.get(
  "/dashboard/calendar",
  isLoggedIn,
  (req, res) => {

    if (
      req.session.user.role !==
      "Chairperson"
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message:
            "Chairperson access only.",
        });
    }


    const month =
      String(
        req.query.month || ""
      ).trim();


    // ==========================================
    // VALIDATE YYYY-MM
    // ==========================================

    if (
      !/^\d{4}-\d{2}$/.test(
        month
      )
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Invalid calendar month.",
        });
    }


    const monthNumber =
      Number(
        month.split("-")[1]
      );


    if (
      monthNumber < 1 ||
      monthNumber > 12
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Invalid calendar month.",
        });
    }


    // ==========================================
    // OPTIONAL EDIT ACTIVITY ID
    // ==========================================

    const rawExcludeId =
      req.query.excludeId;


    let excludeId = null;


    if (
      rawExcludeId !== undefined &&
      rawExcludeId !== null &&
      rawExcludeId !== ""
    ) {
      excludeId =
        Number(rawExcludeId);


      if (
        !Number.isInteger(
          excludeId
        ) ||
        excludeId <= 0
      ) {
        return res
          .status(400)
          .json({
            success: false,
            message:
              "Invalid activity ID.",
          });
      }
    }


    // ==========================================
    // GET ACTIVITIES FOR REQUESTED MONTH
    // ==========================================

    let sql = `
  SELECT
    id,
    activity_name,
    department,

    DATE_FORMAT(
      start_date,
      '%Y-%m-%d'
    ) AS start_date,

    DATE_FORMAT(
      end_date,
      '%Y-%m-%d'
    ) AS end_date,

    \`time\`

  FROM defense_schedule

  WHERE
    start_date <
      DATE_ADD(
        STR_TO_DATE(
          CONCAT(?, '-01'),
          '%Y-%m-%d'
        ),
        INTERVAL 1 MONTH
      )

    AND

    end_date >=
      STR_TO_DATE(
        CONCAT(?, '-01'),
        '%Y-%m-%d'
      )
`;


    const params = [
      month,
      month
    ];


    // ==========================================
    // EDIT MODE:
    // EXCLUDE CURRENT ACTIVITY
    // ==========================================

    if (excludeId) {
      sql += `
        AND id <> ?
      `;

      params.push(
        excludeId
      );
    }


 sql += `
  ORDER BY
    start_date ASC
`;


    db.query(
      sql,
      params,
      (err, rows) => {

        if (err) {
          console.error(
            "CALENDAR LOAD ERROR:",
            err
          );

          return res
            .status(500)
            .json({
              success: false,
              message:
                "Unable to load schedule calendar.",
            });
        }


        const userDepartment =
          req.session.user.department;


        // ======================================
        // OTHER DEPARTMENT'S DATE SHOULD STILL
        // APPEAR BUSY, BUT DON'T EXPOSE DETAILS
        // ======================================

        const events =
          rows.map(
            (row) => {

              const canViewDetails =
                userDepartment === "RD" ||
                row.department ===
                  userDepartment;


            return {
  id:
    row.id,

  start_date:
    row.start_date,

  end_date:
    row.end_date,

                activity_name:
                  canViewDetails
                    ? row.activity_name
                    : "Unavailable",

                department:
                  canViewDetails
                    ? row.department
                    : null,

                time:
                  canViewDetails
                    ? row.time
                    : null,
              };
            }
          );


        return res.json({
          success: true,

          month:
            month,

          events:
            events,
        });
      }
    );
  }
);


// ============================================================
// ADD ACTIVITY
// ============================================================

app.post(
  "/dashboard/upload",
  isLoggedIn,
  (req, res) => {

    if (
      req.session.user.role !==
      "Chairperson"
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message:
            "Chairperson access only.",
        });
    }


    const activity_name =
      String(
        req.body.activity_name || ""
      ).trim();


    const department =
      String(
        req.body.department || ""
      ).trim();
const research_group_count =
  Number(
    req.body.research_group_count
  );

 const start_date =
  String(
    req.body.start_date || ""
  ).trim();


const end_date =
  String(
    req.body.end_date || ""
  ).trim();


    const time =
      String(
        req.body.time || ""
      ).trim();


    const panelists =
      String(
        req.body.panelists || ""
      ).trim();


    // ==========================================
    // REQUIRED FIELDS
    // ==========================================

if (
  !activity_name ||
  !department ||
  !Number.isInteger(research_group_count) ||
  research_group_count < 1 ||
  !start_date ||
  !end_date ||
  !time
) {
  return res
    .status(400)
    .json({
      success: false,
      message:
        "Please complete all required fields.",
    });
}


    // ==========================================
    // VALIDATE DATE
    // ==========================================

   if (
  !isValidScheduleRange(
    start_date,
    end_date
  )
) {
  return res
    .status(400)
    .json({
      success: false,
      message:
        "Please select a valid schedule date range.",
    });
}


    // ==========================================
    // DON'T ALLOW PAST DATE
    // ==========================================

    const today =
      getTodayInPhilippines();


  if (
  start_date < today
){
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Past dates cannot be scheduled.",
        });
    }


    // ==========================================
    // NON-RD CHAIRPERSON:
    // OWN DEPARTMENT ONLY
    // ==========================================

  if (
  req.session.user.department !== "RD" &&
  department !== req.session.user.department
) {
  return res
    .status(403)
    .json({
      success: false,
      message:
        "You can only create activities for your own department.",
    });
}


    // ==========================================
    // CHECK IF DATE IS AVAILABLE
    // ==========================================

findScheduleConflict(
  start_date,
  end_date,
  null,
  (conflictErr, conflicts) => {

    if (conflictErr) {
      console.error(
        "SCHEDULE CONFLICT CHECK ERROR:",
        conflictErr
      );

      return res
        .status(500)
        .json({
          success: false,
          message:
            "Unable to check schedule availability.",
        });
    }

    if (
      conflicts &&
      conflicts.length > 0
    ) {
      return res
        .status(409)
        .json({
          success: false,
          code: "DATE_UNAVAILABLE",
          message:
            "One or more dates in this range are already scheduled. Please select another available range.",
        });
    }

    // INSERT ACTIVITY continues here




        // ======================================
        // INSERT ACTIVITY
        // ======================================

        const created_by =
          req.session.user.id;


const sql = `
  INSERT INTO defense_schedule
  (
    activity_name,
    department,
    research_group_count,
    start_date,
    end_date,
    \`time\`,
    panelists,
    created_by
  )

  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`;

db.query(
  sql,
  [
    activity_name,
    department,
    research_group_count,
    start_date,
    end_date,
    time,
    panelists,
    created_by,
  ],
  (err) => {
    if (err) {
      console.error(
        "ACTIVITY INSERT ERROR:",
        err
      );

      return res
        .status(500)
        .json({
          success: false,
          message:
            "Unable to add activity.",
        });
    }

    return res.json({
      success: true,
      message:
        "Activity added successfully.",
    });
  }
);
      }
    );
  }
);


// ============================================================
// GET ONE ACTIVITY FOR EDIT PAGE
// ============================================================

app.get(
  "/dashboard/activity-data/:id",
  isLoggedIn,
  (req, res) => {

    if (
      req.session.user.role !==
      "Chairperson"
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message:
            "Chairperson access only.",
        });
    }


    const activityId =
      Number(
        req.params.id
      );


    if (
      !Number.isInteger(
        activityId
      ) ||
      activityId <= 0
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Invalid activity ID.",
        });
    }


  const sql = `
  SELECT
    id,
    activity_name,
    department,
    research_group_count,

    DATE_FORMAT(
      start_date,
      '%Y-%m-%d'
    ) AS start_date,

    DATE_FORMAT(
      end_date,
      '%Y-%m-%d'
    ) AS end_date,

    \`time\`,
    panelists,
    created_by

  FROM defense_schedule

  WHERE id = ?

  LIMIT 1
`;


    db.query(
      sql,
      [
        activityId
      ],
      (err, results) => {

        if (err) {
          console.error(
            "ACTIVITY DATA ERROR:",
            err
          );

          return res
            .status(500)
            .json({
              success: false,
              message:
                "Unable to load activity.",
            });
        }


        const activity =
          results[0];


        if (!activity) {
          return res
            .status(404)
            .json({
              success: false,
              message:
                "Activity not found.",
            });
        }


        // ======================================
        // NON-RD CAN ONLY ACCESS OWN DEPARTMENT
        // ======================================

        if (
          req.session.user.department !==
            "RD" &&
          activity.department !==
            req.session.user.department
        ) {
          return res
            .status(403)
            .json({
              success: false,
              message:
                "You do not have permission to edit this activity.",
            });
        }


        return res.json(
          activity
        );
      }
    );
  }
);


// ============================================================
// UPDATE ACTIVITY
// ============================================================

app.put(
  "/dashboard/update/:id",
  isLoggedIn,
  (req, res) => {

    if (
      req.session.user.role !==
      "Chairperson"
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message:
            "Chairperson access only.",
        });
    }


    const activityId =
      Number(
        req.params.id
      );


    if (
      !Number.isInteger(
        activityId
      ) ||
      activityId <= 0
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Invalid activity ID.",
        });
    }


    const activity_name =
      String(
        req.body.activity_name || ""
      ).trim();


    const department =
      String(
        req.body.department || ""
      ).trim();
const research_group_count =
  Number(
    req.body.research_group_count
  );

const start_date =
  String(
    req.body.start_date || ""
  ).trim();


const end_date =
  String(
    req.body.end_date || ""
  ).trim();


    const time =
      String(
        req.body.time || ""
      ).trim();


    const panelists =
      String(
        req.body.panelists || ""
      ).trim();


    // ==========================================
    // REQUIRED FIELDS
    // ==========================================

 if (
  !activity_name ||
  !department ||
  !Number.isInteger(research_group_count) ||
  research_group_count < 1 ||
  !start_date ||
  !end_date ||
  !time
) {
  return res
    .status(400)
    .json({
      success: false,
      message:
        "Please complete all required fields.",
    });
}


    // ==========================================
    // VALIDATE DATE
    // ==========================================

if (
  !isValidScheduleRange(
    start_date,
    end_date
  )
) {
  return res
    .status(400)
    .json({
      success: false,
      message:
        "Please select a valid schedule date range.",
    });
}


    // ==========================================
    // DON'T ALLOW MOVING TO A PAST DATE
    // ==========================================

    const today =
      getTodayInPhilippines();


if (
  start_date < today
) {
  return res
    .status(400)
    .json({
      success: false,
      message:
        "Past dates cannot be scheduled.",
    });
}


    // ==========================================
    // LOAD ORIGINAL ACTIVITY FIRST
    // ==========================================

    db.query(
      `
        SELECT
          id,
          department

        FROM defense_schedule

        WHERE id = ?

        LIMIT 1
      `,
      [
        activityId
      ],
      (
        loadErr,
        rows
      ) => {

        if (loadErr) {
          console.error(
            "ACTIVITY UPDATE LOAD ERROR:",
            loadErr
          );

          return res
            .status(500)
            .json({
              success: false,
              message:
                "Unable to load activity.",
            });
        }


        const existingActivity =
          rows[0];


        if (
          !existingActivity
        ) {
          return res
            .status(404)
            .json({
              success: false,
              message:
                "Activity not found.",
            });
        }


        // ======================================
        // NON-RD:
        // ONLY OWN DEPARTMENT'S ACTIVITY
        // ======================================

        if (
          req.session.user.department !==
            "RD" &&
          existingActivity.department !==
            req.session.user.department
        ) {
          return res
            .status(403)
            .json({
              success: false,
              message:
                "You do not have permission to edit this activity.",
            });
        }


        // ======================================
        // NON-RD CANNOT MOVE IT TO OTHER DEPT
        // ======================================

        if (
          req.session.user.department !==
            "RD" &&
          department !==
            req.session.user.department
        ) {
          return res
            .status(403)
            .json({
              success: false,
              message:
                "You cannot move this activity to another department.",
            });
        }


        // ======================================
        // CHECK DATE
        //
        // Exclude this activity's own ID,
        // so its current date stays available
        // while editing.
        // ======================================

findScheduleConflict(
  start_date,
  end_date,
  activityId,
          (
            conflictErr,
            conflicts
          ) => {

            if (
              conflictErr
            ) {
              console.error(
                "UPDATE DATE CONFLICT ERROR:",
                conflictErr
              );

              return res
                .status(500)
                .json({
                  success: false,
                  message:
                    "Unable to check date availability.",
                });
            }


            if (
              conflicts &&
              conflicts.length > 0
            ) {
              return res
                .status(409)
                .json({
                  success: false,

                  code:
                    "DATE_UNAVAILABLE",

message:
  "One or more dates in this range are already scheduled. Please select another available range.",
                });
            }


            // ==================================
            // UPDATE
            // ==================================

const sql = `
  UPDATE defense_schedule

  SET
    activity_name = ?,
    department = ?,
    research_group_count = ?,
    start_date = ?,
    end_date = ?,
    \`time\` = ?,
    panelists = ?

  WHERE id = ?
`;


            db.query(
              sql,
            [
  activity_name,
  department,
  research_group_count,
  start_date,
  end_date,
  time,
  panelists,
  activityId,
],
              (err) => {

                if (err) {

                  if (
                    err.code ===
                    "ER_DUP_ENTRY"
                  ) {
                    return res
                      .status(409)
                      .json({
                        success: false,

                        code:
                          "DATE_UNAVAILABLE",

                        message:
                          "This date has just been scheduled by another activity. Please select another date.",
                      });
                  }


                  console.error(
                    "ACTIVITY UPDATE ERROR:",
                    err
                  );


                  return res
                    .status(500)
                    .json({
                      success: false,
                      message:
                        "Unable to update activity.",
                    });
                }


                return res.json({
                  success: true,

                  message:
                    "Activity updated successfully.",
                });
              }
            );
          }
        );
      }
    );
  }
);


// ============================================================
// DELETE ACTIVITY
// ============================================================

app.delete(
  "/dashboard/delete/:id",
  isLoggedIn,
  (req, res) => {

    if (
      req.session.user.role !==
      "Chairperson"
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message:
            "Chairperson access only.",
        });
    }


    const activityId =
      Number(
        req.params.id
      );


    if (
      !Number.isInteger(
        activityId
      ) ||
      activityId <= 0
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Invalid activity ID.",
        });
    }


    const userDepartment =
      req.session.user.department;


    let sql;

    let params;


    // ==========================================
    // RD CAN DELETE ANY DEPARTMENT ACTIVITY
    // ==========================================

    if (
      userDepartment === "RD"
    ) {
      sql = `
        DELETE FROM defense_schedule

        WHERE id = ?
      `;

      params = [
        activityId
      ];
    }

    // ==========================================
    // DEPT CHAIRPERSON:
    // OWN DEPARTMENT ONLY
    // ==========================================

    else {
      sql = `
        DELETE FROM defense_schedule

        WHERE
          id = ?
          AND department = ?
      `;

      params = [
        activityId,
        userDepartment,
      ];
    }


    db.query(
      sql,
      params,
      (
        err,
        result
      ) => {

        if (err) {
          console.error(
            "ACTIVITY DELETE ERROR:",
            err
          );

          return res
            .status(500)
            .json({
              success: false,
              message:
                "Unable to delete activity.",
            });
        }


        if (
          result.affectedRows === 0
        ) {
          return res
            .status(404)
            .json({
              success: false,
              message:
                "Activity not found or you do not have permission to delete it.",
            });
        }


        return res.json({
          success: true,

          message:
            "Activity deleted successfully.",
        });
      }
    );
  }
);

app.get("/panelist/defense-schedule", (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({
      success: false,
      message: "Not logged in",
    });
  }

  const department = req.session.user.department;

 const sql = `
  SELECT
    id,
    activity_name,
    department,
    research_group_count,

    DATE_FORMAT(
      start_date,
      '%Y-%m-%d'
    ) AS start_date,

    DATE_FORMAT(
      end_date,
      '%Y-%m-%d'
    ) AS end_date,

    \`time\`,
    panelists,
    created_by

  FROM defense_schedule

  WHERE department = ?

  ORDER BY
    start_date ASC,
    \`time\` ASC
`;

  db.query(sql, [department], (err, results) => {
    if (err) {
      return res.json({
        success: false,
        error: err,
      });
    }

    res.json({
      success: true,
      data: results,
    });
  });
});
app.get("/chairperson/search-panelists", isLoggedIn, async (req, res) => {
  try {
    const { keyword, department } = req.query;

    if (!keyword || keyword.trim().length < 4) {
      return res.json([]);
    }

    if (!department) {
      return res.status(400).json({
        success: false,
        message: "Department is required.",
      });
    }

    const search = `%${keyword.trim()}%`;

    const [rows] = await db.promise().query(
      `
            SELECT
                id,
                first_name,
                last_name,
                email,
                department,
                role
            FROM users
            WHERE
                (
                    (
                        department = ?
                        AND role IN ('Panelist', 'Chairperson')
                    )
                    OR
                    (
                        department = 'RD'
                        AND role = 'Chairperson'
                    )
                )
                AND
                (
                    CONCAT(first_name, ' ', last_name) LIKE ?
                    OR first_name LIKE ?
                    OR last_name LIKE ?
                    OR email LIKE ?
                )
            ORDER BY
                CASE
                    WHEN role = 'Chairperson' THEN 0
                    ELSE 1
                END,
                first_name ASC,
                last_name ASC
            LIMIT 20
        `,
      [department, search, search, search, search],
    );

    const panelists = rows.map((user) => ({
      id: user.id,
      name: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
      email: user.email,
      department: user.department,
      role: user.role,
    }));

    res.json(panelists);
  } catch (error) {
    console.error("Panelist/Chairperson search error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to search panelists.",
    });
  }
});
//CREATE GROUP
app.get("/student/search-members", (req, res) => {
  const rawKeyword = String(req.query.keyword || "").trim();
  const currentUserId = req.query.currentUserId;
  const userDepartment = req.session.user?.department;

  if (!userDepartment) {
    return res.status(401).json([]);
  }

  if (rawKeyword.length < 4) {
    return res.json([]);
  }

  const keyword = `%${rawKeyword}%`;

  const sql = `
        SELECT
            u.id,
            CONCAT(u.first_name, ' ', u.last_name) AS name,
            u.email
        FROM users u
        WHERE
            u.role = 'Student'
            AND u.department = ?
            AND u.id != ?
            AND NOT EXISTS (
                SELECT 1
                FROM group_members gm
                WHERE gm.user_id = u.id
            )
            AND (
                u.first_name LIKE ?
                OR u.last_name LIKE ?
                OR u.email LIKE ?
            )
        LIMIT 10
    `;

  db.query(
    sql,
    [userDepartment, currentUserId, keyword, keyword, keyword],
    (err, result) => {
      if (err) {
        console.log(err);
        return res.status(500).json([]);
      }

      res.json(result);
    },
  );
});

app.get("/student/search-adviser", (req, res) => {
  const rawKeyword = String(req.query.keyword || "").trim();
  const userDepartment = req.session.user?.department;

  if (!userDepartment) {
    return res.status(401).json([]);
  }

  if (rawKeyword.length < 4) {
    return res.json([]);
  }

  const keyword = `%${rawKeyword}%`;

  const sql = `
      SELECT
          id,
          CONCAT(first_name,' ',last_name) AS name,
          email,
          department
      FROM users
      WHERE
          role IN ('Chairperson','Panelist')
          AND department = ?
          AND (
              CONCAT(first_name,' ',last_name) LIKE ?
              OR email LIKE ?
          )
      LIMIT 10
  `;

  db.query(sql, [userDepartment, keyword, keyword], (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json([]);
    }

    res.json(result);
  });
});

app.post("/student/create-group", (req, res) => {
  let { title, adviser_id, members, access_users, created_by } = req.body;

  const studentDepartment = req.session.user.department;
  if (!title) {
    return res.json({
      success: false,
      message: "Please enter a title.",
    });
  }

  if (!members) {
    members = [];
  }

  db.query(
    "SELECT group_id FROM group_members WHERE user_id=?",
    [created_by],
    (err, existing) => {
      if (err) {
        return res.status(500).json(err);
      }

      if (existing.length > 0) {
        return res.json({
          success: false,
          message: "You already belong to a group.",
        });
      }

      if (!members.includes(created_by)) {
        members.push(created_by);
      }

      db.query(
        "SELECT year_level, block FROM users WHERE id = ?",
        [created_by],
        (errUser, userResult) => {
          if (errUser) {
            return res.status(500).json(errUser);
          }

          const yearLevel = userResult[0].year_level;
          const block = userResult[0].block;

          const sql = `
            INSERT INTO \`groups\`
            (
                title,
                adviser_id,
                created_by,
                department,
                year_level,
                block
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `;

          db.query(
            sql,
            [
              title,
              adviser_id || null,
              created_by,
              studentDepartment,
              yearLevel,
              block,
            ],
            (err, result) => {
              if (err) {
                return res.status(500).json(err);
              }

              const groupId = result.insertId;

              const values = members.map((memberId) => [groupId, memberId]);

              db.query(
                "INSERT INTO group_members (group_id, user_id) VALUES ?",
                [values],
                (err2) => {
                  if (err2) {
                    return res.status(500).json(err2);
                  }

                  // Save additional access users
                  if (access_users && access_users.length) {
                    const accessValues = access_users.map((user) => [
                      groupId,
                      user.id,
                    ]);

                    db.query(
                      "INSERT INTO group_access_users (group_id, user_id) VALUES ?",
                      [accessValues],
                      (err3) => {
                        if (err3) {
                          console.log(err3);
                          return res.status(500).json(err3);
                        }

                        res.json({
                          success: true,
                        });
                      },
                    );
                  } else {
                    res.json({
                      success: true,
                    });
                  }
                },
              );
            },
          );
        },
      );
    },
  );
});

app.get("/student/check-group", (req, res) => {
  console.log("SESSION:", req.session.user);

  const userId = req.session.user?.id;

  if (!userId) {
    return res.json({ hasGroup: false });
  }

  db.query(
    "SELECT group_id FROM group_members WHERE user_id = ?",
    [userId],
    (err, result) => {
      if (err) {
        return res.status(500).json({ hasGroup: false });
      }

      console.log("GROUP CHECK RESULT:", result);

      res.json({
        hasGroup: result.length > 0,
      });
    },
  );
});

app.get("/student/search-access-users", (req, res) => {
  const rawKeyword = String(req.query.keyword || "").trim();
  const userDepartment = req.session.user?.department;

  if (!userDepartment) {
    return res.status(401).json([]);
  }

  if (rawKeyword.length < 4) {
    return res.json([]);
  }

  const keyword = `%${rawKeyword}%`;

  const sql = `
        SELECT
            id,
            CONCAT(first_name,' ',last_name) AS name,
            email,
            department,
            role
        FROM users
        WHERE
            role IN ('Chairperson', 'Panelist')
            AND department = ?
            AND (
                CONCAT(first_name,' ',last_name) LIKE ?
                OR email LIKE ?
            )
        LIMIT 10
    `;

  db.query(sql, [userDepartment, keyword, keyword], (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json([]);
    }

    res.json(result);
  });
});

app.get("/student/my-group-details", (req, res) => {
  const userId = req.session.user?.id;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  const sql = `
        SELECT
            g.group_id,
            g.title,
            g.adviser_id,
            u.first_name,
            u.last_name
        FROM \`groups\` g
        JOIN group_members gm
            ON g.group_id = gm.group_id
        LEFT JOIN users u
            ON g.adviser_id = u.id
        WHERE gm.user_id = ?
        LIMIT 1
    `;

  db.query(sql, [userId], (err, groupResult) => {
    if (err) {
      console.log(err);
      return res.status(500).json(err);
    }

    if (groupResult.length === 0) {
      return res.json({});
    }

    const group = groupResult[0];

    db.query(
      `
            SELECT
                user_id AS id,
                CONCAT(first_name,' ',last_name) AS name,
                email
            FROM group_members gm
            JOIN users u
                ON gm.user_id = u.id
            WHERE gm.group_id = ?
            `,
      [group.group_id],
      (err2, members) => {
        if (err2) {
          console.log(err2);
          return res.status(500).json(err2);
        }
        db.query(
          `
SELECT
    gau.user_id AS id,
    CONCAT(u.first_name,' ',u.last_name) AS name,
    u.email
FROM group_access_users gau
JOIN users u
ON gau.user_id=u.id
WHERE gau.group_id=?
`,
          [group.group_id],
          (err3, accessUsers) => {
            if (err3) {
              console.log(err3);
              return res.status(500).json(err3);
            }

            res.json({
              id: group.group_id,

              title: group.title,

              adviser: group.adviser_id
                ? {
                    id: group.adviser_id,
                    name: `${group.first_name} ${group.last_name}`,
                  }
                : null,

              members,

              access_users: accessUsers,
            });
          },
        );
      },
    );
  });
});

app.post("/student/update-group", (req, res) => {
  const { group_id, title, adviser_id, members, access_users } = req.body;

  const userId = req.session.user.id;

  // Verify the logged-in user belongs to this group
  db.query(
    `
        SELECT *
        FROM group_members
        WHERE group_id = ?
        AND user_id = ?
        `,
    [group_id, userId],
    (err, rows) => {
      if (err) {
        return res.status(500).json(err);
      }

      if (rows.length === 0) {
        return res.json({
          success: false,
          message: "Access denied.",
        });
      }

      // =========================
      // User is a member, continue
      // =========================
      db.query(
        `
                UPDATE \`groups\`
                SET
                    title = ?,
                    adviser_id = ?
                WHERE group_id = ?
                `,
        [title, adviser_id || null, group_id],
        (err) => {
          if (err) {
            console.log(err);
            return res.json({
              success: false,
              message: "Failed to update group.",
            });
          }

          // Remove all members
          db.query(
            "DELETE FROM group_members WHERE group_id=?",
            [group_id],
            (err2) => {
              if (err2) {
                console.log(err2);
                return res.json({
                  success: false,
                });
              }

              const values = members.map((id) => [group_id, id]);

              db.query(
                "INSERT INTO group_members(group_id,user_id) VALUES ?",
                [values],
                (err3) => {
                  if (err3) {
                    console.log(err3);
                    return res.json({
                      success: false,
                    });
                  }

                  // Remove old access users
                  db.query(
                    "DELETE FROM group_access_users WHERE group_id=?",
                    [group_id],
                    (err4) => {
                      if (err4) {
                        console.log(err4);
                        return res.json({
                          success: false,
                        });
                      }

                      // Save new access users
                      if (access_users && access_users.length) {
                        const accessValues = access_users.map((user) => [
                          group_id,
                          user.id,
                        ]);

                        db.query(
                          "INSERT INTO group_access_users(group_id,user_id) VALUES ?",
                          [accessValues],
                          (err5) => {
                            if (err5) {
                              console.log(err5);
                              return res.json({
                                success: false,
                              });
                            }

                            res.json({
                              success: true,
                            });
                          },
                        );
                      } else {
                        res.json({
                          success: true,
                        });
                      }
                    },
                  );
                },
              );
            },
          );
        },
      );
    },
  );
});

app.post("/student/leave-group", (req, res) => {
  const { group_id } = req.body;
  const user_id = req.session.user.id;

  db.query(
    "DELETE FROM group_members WHERE group_id=? AND user_id=?",
    [group_id, user_id],
    (err) => {
      if (err) {
        console.log(err);

        return res.json({
          success: false,
          message: "Unable to leave group.",
        });
      }

      // Check if the group has any members left
      db.query(
        "SELECT * FROM group_members WHERE group_id=?",
        [group_id],
        (err2, members) => {
          if (err2) {
            return res.json({
              success: false,
            });
          }

          // Delete empty group
          if (members.length === 0) {
            db.query("DELETE \`groups\` WHERE group_id=?", [group_id], () => {
              res.json({
                success: true,
              });
            });
          } else {
            res.json({
              success: true,
            });
          }
        },
      );
    },
  );
});

app.get("/panelist/group-info/:groupId", (req, res) => {
  const groupId = req.params.groupId;
  const userId = req.session.user?.id;
  const userRole = req.session.user?.role;
  const userDepartment = req.session.user?.department;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  const sql = `
        SELECT
            g.group_id,
            g.title,
            g.department,
            g.adviser_id,
            CASE
                WHEN g.adviser_id=? THEN 'adviser'
                WHEN EXISTS(
                    SELECT 1
                    FROM group_access_users gau
                    WHERE gau.group_id=g.group_id
                    AND gau.user_id=?
                ) THEN 'access'
                ELSE 'none'
            END AS permission
        FROM \`groups\` g
        WHERE g.group_id=?
        AND g.department=?
        LIMIT 1
    `;

  db.query(
    sql,
    [userId, userId, groupId, userDepartment],
    (err, groupResult) => {
      if (err) {
        console.error("Group info SQL error:", err);
        return res.status(500).json({
          success: false,
          message: "Database error while loading group.",
        });
      }

      if (groupResult.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Group not found or access denied.",
        });
      }

      const group = groupResult[0];

      db.query(
        `
                SELECT
                    u.id,
                    CONCAT(u.first_name,' ',u.last_name) AS name,
                    u.email
                FROM group_members gm
                JOIN users u ON gm.user_id=u.id
                WHERE gm.group_id=?
                ORDER BY u.last_name,u.first_name
                `,
        [groupId],
        (err2, members) => {
          if (err2) {
            console.error("Members SQL error:", err2);
            return res.status(500).json({
              success: false,
              message: "Failed to load group members.",
            });
          }

          function loadAccessUsers() {
            db.query(
              `
                            SELECT
                                u.id,
                                CONCAT(u.first_name,' ',u.last_name) AS name,
                                u.email
                            FROM group_access_users gau
                            JOIN users u ON gau.user_id=u.id
                            WHERE gau.group_id=?
                            ORDER BY u.last_name,u.first_name
                            `,
              [groupId],
              (err4, accessUsers) => {
                if (err4) {
                  console.error("Access users SQL error:", err4);
                  return res.status(500).json({
                    success: false,
                    message: "Failed to load access users.",
                  });
                }

                return res.json({
                  success: true,
                  group: {
                    group_id: group.group_id,
                    title: group.title,
                    department: group.department,
                    current_user_id: userId,
                    current_role: userRole,
                    current_department: userDepartment,
                    permission: group.permission,
                    adviser: group.adviser || null,
                    members: members,
                    access_users: accessUsers,
                  },
                });
              },
            );
          }

          if (!group.adviser_id) {
            group.adviser = null;
            loadAccessUsers();
            return;
          }

          db.query(
            `
                        SELECT
                            id,
                            CONCAT(first_name,' ',last_name) AS name,
                            email
                        FROM users
                        WHERE id=?
                        `,
            [group.adviser_id],
            (err3, adviserResult) => {
              if (err3) {
                console.error("Adviser SQL error:", err3);
                return res.status(500).json({
                  success: false,
                  message: "Failed to load adviser.",
                });
              }

              group.adviser =
                adviserResult.length > 0 ? adviserResult[0] : null;

              loadAccessUsers();
            },
          );
        },
      );
    },
  );
});

app.post("/panelist/leave-access", (req, res) => {
  const userId = req.session.user.id;
  const { group_id } = req.body;

  db.query(
    `
        DELETE FROM group_access_users
        WHERE group_id=?
        AND user_id=?
        `,
    [group_id, userId],
    (err) => {
      if (err) {
        console.error("Leave access error:", err);
        return res.json({
          success: false,
          message: "Unable to leave group access.",
        });
      }

      res.json({
        success: true,
      });
    },
  );
});

app.post("/panelist/leave-group", (req, res) => {
  const userId = req.session.user?.id;
  const groupId = req.body.group_id;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  db.query(
    `
        UPDATE \`groups\`
        SET adviser_id = NULL
        WHERE group_id = ?
        AND adviser_id = ?
        `,
    [groupId, userId],
    (err, result) => {
      if (err) {
        console.error("Leave adviser error:", err);

        return res.status(500).json({
          success: false,
          message: "Unable to leave as adviser.",
        });
      }

      if (result.affectedRows === 0) {
        return res.json({
          success: false,
          message: "You are not the adviser of this group.",
        });
      }

      res.json({
        success: true,
      });
    },
  );
});

app.get("/panelist/search-members", (req, res) => {
const keyword = String(req.query.keyword || "").trim();
const userDepartment = req.session.user?.department;

if (!userDepartment) {
  return res.json([]);
}

if (keyword.length < 4) {
  return res.json([]);
}

const search = `%${keyword}%`;

  const sql = `
        SELECT 
            id,
            CONCAT(first_name, ' ', last_name) AS name,
            email
        FROM users
        WHERE role = 'Student'
        AND status = 'approved'
        AND department = ?
        AND (
            CONCAT(first_name, ' ', last_name) LIKE ?
            OR email LIKE ?
        )
        ORDER BY first_name ASC, last_name ASC
        LIMIT 20
    `;

  db.query(sql, [userDepartment, search, search], (err, results) => {
    if (err) {
      console.error("Panelist member search error:", err);

      return res.status(500).json({
        success: false,
        message: "Failed to search members.",
      });
    }

    res.json(results);
  });
});

app.post("/panelist/update-group", (req, res) => {
  const { group_id, title, adviser_id, members, access_users } = req.body;

  const userId = req.session.user?.id;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  if (!group_id) {
    return res.json({
      success: false,
      message: "Group ID is required.",
    });
  }

  // ==========================================
  // VERIFY THAT CURRENT USER IS THE ADVISER
  // ==========================================

  db.query(
    `
        SELECT group_id
        FROM \`groups\`
        WHERE group_id = ?
        AND adviser_id = ?
        `,
    [group_id, userId],
    (err, result) => {
      if (err) {
        console.error("Verify adviser error:", err);

        return res.status(500).json({
          success: false,
          message: "Database error while verifying adviser.",
        });
      }

      if (result.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Only the adviser can edit this group.",
        });
      }

      // ==========================================
      // UPDATE GROUP TITLE AND ADVISER
      // ==========================================

      db.query(
        `
                UPDATE \`groups\`
                SET
                    title = ?,
                    adviser_id = ?
                WHERE group_id = ?
                `,
        [title, adviser_id || null, group_id],
        (err2) => {
          if (err2) {
            console.error("Update group error:", err2);

            return res.status(500).json({
              success: false,
              message: "Failed to update group information.",
            });
          }

          // ==========================================
          // DELETE OLD MEMBERS
          // ==========================================

          db.query(
            `
                        DELETE FROM group_members
                        WHERE group_id = ?
                        `,
            [group_id],
            (err3) => {
              if (err3) {
                console.error("Delete members error:", err3);

                return res.status(500).json({
                  success: false,
                  message: "Failed to update group members.",
                });
              }

              // ==========================================
              // INSERT NEW MEMBERS
              // ==========================================

              const memberIds = Array.isArray(members)
                ? members.map((id) => Number(id)).filter((id) => !isNaN(id))
                : [];

              // If no members, skip INSERT
              if (memberIds.length === 0) {
                updateAccessUsers();
                return;
              }

              const memberValues = memberIds.map((memberId) => [
                group_id,
                memberId,
              ]);

              db.query(
                `
                                INSERT INTO group_members
                                (group_id, user_id)
                                VALUES ?
                                `,
                [memberValues],
                (err4) => {
                  if (err4) {
                    console.error("Insert members error:", err4);

                    return res.status(500).json({
                      success: false,
                      message: "Failed to save group members.",
                    });
                  }

                  updateAccessUsers();
                },
              );

              // ==========================================
              // UPDATE ACCESS USERS
              // ==========================================

              function updateAccessUsers() {
                db.query(
                  `
                                    DELETE FROM group_access_users
                                    WHERE group_id = ?
                                    `,
                  [group_id],
                  (err5) => {
                    if (err5) {
                      console.error("Delete access users error:", err5);

                      return res.status(500).json({
                        success: false,
                        message: "Failed to update access users.",
                      });
                    }

                    const accessIds = Array.isArray(access_users)
                      ? access_users
                          .map((id) => Number(id))
                          .filter((id) => !isNaN(id))
                      : [];

                    // No access users
                    if (accessIds.length === 0) {
                      return res.json({
                        success: true,
                        message: "Group information updated successfully.",
                      });
                    }

                    const accessValues = accessIds.map((userId) => [
                      group_id,
                      userId,
                    ]);

                    db.query(
                      `
                                            INSERT INTO group_access_users
                                            (group_id, user_id)
                                            VALUES ?
                                            `,
                      [accessValues],
                      (err6) => {
                        if (err6) {
                          console.error("Insert access users error:", err6);

                          return res.status(500).json({
                            success: false,
                            message: "Failed to save access users.",
                          });
                        }

                        return res.json({
                          success: true,
                          message: "Group information updated successfully.",
                        });
                      },
                    );
                  },
                );
              }
            },
          );
        },
      );
    },
  );
});

app.get("/chairperson/group-info/:groupId", (req, res) => {
  const groupId = req.params.groupId;
  const userId = req.session.user?.id;
  const userDepartment = req.session.user?.department;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  const sql = `
        SELECT
            g.group_id,
            g.title,
            g.department,
            g.adviser_id,

            CASE
                WHEN EXISTS (
                    SELECT 1
                    FROM group_members gm2
                    WHERE gm2.group_id = g.group_id
                    AND gm2.user_id = ?
                )
                THEN 1
                ELSE 0
            END AS is_member

        FROM \`groups\` g
        WHERE g.group_id = ?
        AND (
            ? = 'RD'
            OR g.department = ?
        )
        LIMIT 1
    `;

  db.query(
    sql,
    [userId, groupId, userDepartment, userDepartment],
    (err, groupResult) => {
      if (err) {
        console.log(err);
        return res.status(500).json({
          success: false,
          message: "Failed to load group information.",
        });
      }

      if (groupResult.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Group not found or access denied.",
        });
      }

      const group = groupResult[0];

      // =========================
      // GET GROUP MEMBERS
      // =========================

      db.query(
        `
                SELECT
                    u.id,
                    CONCAT(u.first_name, ' ', u.last_name) AS name,
                    u.email
                FROM group_members gm
                JOIN users u
                    ON gm.user_id = u.id
                WHERE gm.group_id = ?
                ORDER BY u.last_name, u.first_name
                `,
        [groupId],
        (err2, members) => {
          if (err2) {
            console.log(err2);
            return res.status(500).json({
              success: false,
              message: "Failed to load group members.",
            });
          }

          // =========================
          // GET ADVISER
          // =========================

          if (!group.adviser_id) {
            loadAccessUsers();
          } else {
            db.query(
              `
                            SELECT
                                id,
                                CONCAT(first_name, ' ', last_name) AS name,
                                email
                            FROM users
                            WHERE id = ?
                            `,
              [group.adviser_id],
              (err3, adviserResult) => {
                if (err3) {
                  console.log(err3);
                  return res.status(500).json({
                    success: false,
                    message: "Failed to load adviser.",
                  });
                }

                group.adviser = adviserResult.length ? adviserResult[0] : null;

                loadAccessUsers();
              },
            );
          }

          // =========================
          // GET ACCESS USERS
          // =========================

          function loadAccessUsers() {
            db.query(
              `
                            SELECT
                                u.id,
                                CONCAT(u.first_name, ' ', u.last_name) AS name,
                                u.email
                            FROM group_access_users gau
                            JOIN users u
                                ON gau.user_id = u.id
                            WHERE gau.group_id = ?
                            ORDER BY u.last_name, u.first_name
                            `,
              [groupId],
              (err4, accessUsers) => {
                if (err4) {
                  console.log(err4);
                  return res.status(500).json({
                    success: false,
                    message: "Failed to load access users.",
                  });
                }

                res.json({
                  success: true,

                  group: {
                    group_id: group.group_id,
                    title: group.title,
                    department: group.department,

                    adviser: group.adviser || null,

                    members: members,

                    access_users: accessUsers,

                    is_member: Boolean(group.is_member),
                  },
                });
              },
            );
          }
        },
      );
    },
  );
});

app.post("/chairperson/leave-group", (req, res) => {
  const userId = req.session.user?.id;
  const groupId = req.body.group_id;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  if (!groupId) {
    return res.json({
      success: false,
      message: "Group ID is required.",
    });
  }

  // =========================
  // VERIFY CHAIRPERSON
  // IS ACTUALLY A MEMBER
  // =========================

  db.query(
    `
        SELECT *
        FROM group_members
        WHERE group_id = ?
        AND user_id = ?
        `,
    [groupId, userId],
    (err, result) => {
      if (err) {
        console.log(err);

        return res.status(500).json({
          success: false,
          message: "Database error.",
        });
      }

      if (result.length === 0) {
        return res.json({
          success: false,
          message: "You are not a member of this group.",
        });
      }

      // =========================
      // REMOVE CHAIRPERSON
      // FROM GROUP MEMBERS
      // =========================

      db.query(
        `
                DELETE FROM group_members
                WHERE group_id = ?
                AND user_id = ?
                `,
        [groupId, userId],
        (err2) => {
          if (err2) {
            console.log(err2);

            return res.status(500).json({
              success: false,
              message: "Unable to leave group.",
            });
          }

          // =========================
          // CHECK IF GROUP IS EMPTY
          // =========================

          db.query(
            `
                        SELECT *
                        FROM group_members
                        WHERE group_id = ?
                        `,
            [groupId],
            (err3, members) => {
              if (err3) {
                console.log(err3);

                return res.json({
                  success: false,
                });
              }

              // =========================
              // DELETE EMPTY GROUP
              // =========================

              if (members.length === 0) {
                db.query(
                  `
                                    DELETE \`groups\`
                                    WHERE group_id = ?
                                    `,
                  [groupId],
                  (err4) => {
                    if (err4) {
                      console.log(err4);

                      return res.json({
                        success: false,
                        message: "Could not delete empty group.",
                      });
                    }

                    return res.json({
                      success: true,
                    });
                  },
                );
              } else {
                return res.json({
                  success: true,
                });
              }
            },
          );
        },
      );
    },
  );
});

app.get("/chairperson/department-group-count", (req, res) => {
  console.log("=== DEPARTMENT GROUP COUNT API CALLED ===");
  console.log("SESSION USER:", req.session.user);
  if (!req.session.user) {
    console.log("NO SESSION USER");
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  const userDepartment = req.session.user.department;
  console.log("USER DEPARTMENT:", userDepartment);
  let sql = `
        SELECT
            d.department,
            COUNT(g.group_id) AS group_count
        FROM (
            SELECT 'SABM' AS department
            UNION SELECT 'SIT'
UNION SELECT 'SPHS'
            UNION SELECT 'STE'
            UNION SELECT 'STHM'
        ) d
        LEFT JOIN \`groups\` g
            ON g.department = d.department
    `;

  let params = [];

  if (userDepartment !== "RD") {
    sql += ` WHERE d.department = ? `;
    params.push(userDepartment);
  }

  sql += ` GROUP BY d.department`;
  console.log("SQL:", sql);
  console.log("PARAMS:", params);
  db.query(sql, params, (err, result) => {
    if (err) {
      console.error("=== DEPARTMENT GROUP COUNT SQL ERROR ===");
      return res.status(500).json(err);
    }
    console.log("DEPARTMENT GROUP COUNT RESULT:", result);
    res.json(result);
  });
});
// ============================================================
// PANELIST - GET RESEARCH GROUPS
// WITH PERSONAL BOOKMARK STATUS
// ============================================================

app.get(
    "/panelist/research-groups/:department",
    isLoggedIn,
    (req, res) => {

        const user =
            req.session.user;

        if (
            !user ||
            user.role !== "Panelist"
        ) {

            return res.status(403).json({
                success: false,
                message: "Panelist access only."
            });

        }


        const requestedDepartment =
            String(
                req.params.department || ""
            )
                .trim()
                .toUpperCase();


        const userDepartment =
            String(
                user.department || ""
            )
                .trim()
                .toUpperCase();


        if (
            !requestedDepartment ||
            requestedDepartment !== userDepartment
        ) {

            return res.status(403).json({
                success: false,
                message: "Access denied."
            });

        }


        const sql = `
            SELECT
                g.group_id,
                g.title,
                g.created_at,
                g.year_level,
                g.block,

                CASE
                    WHEN EXISTS (
                        SELECT 1

                        FROM panelist_group_bookmarks pgb

                        WHERE
                            pgb.panelist_id = ?
                            AND
                            pgb.group_id = g.group_id
                    )
                    THEN 1
                    ELSE 0
                END AS is_bookmarked,

                CONCAT(
                    u.first_name,
                    ' ',
                    u.last_name
                ) AS adviser,

                GROUP_CONCAT(
                    CONCAT(
                        s.first_name,
                        ' ',
                        s.last_name
                    )
                    SEPARATOR ', '
                ) AS members

            FROM \`groups\` g

            LEFT JOIN users u
                ON g.adviser_id = u.id

            LEFT JOIN group_members gm
                ON g.group_id = gm.group_id

            LEFT JOIN users s
                ON gm.user_id = s.id

            WHERE
                g.department = ?

            GROUP BY
                g.group_id
        `;


        db.query(
            sql,
            [
                user.id,
                requestedDepartment
            ],
            (error, result) => {

                if (error) {

                    console.error(
                        "PANELIST RESEARCH GROUPS ERROR:",
                        error
                    );


                    return res.status(500).json({
                        success: false,
                        message:
                            "Failed to load research groups."
                    });

                }


                return res.json(
                    result
                );

            }
        );

    }
);
// ============================================================
// PANELIST - ADD GROUP BOOKMARK
// ============================================================

app.post(
    "/panelist/group-bookmarks/:groupId",
    isLoggedIn,
    (req, res) => {

        const user =
            req.session.user;


        const groupId =
            Number(
                req.params.groupId
            );


        if (
            !user ||
            user.role !== "Panelist"
        ) {

            return res.status(403).json({
                success: false,
                message:
                    "Only panelists can bookmark research groups."
            });

        }


        if (
            !Number.isInteger(
                groupId
            ) ||
            groupId <= 0
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Invalid research group ID."
            });

        }


        // ====================================================
        // VERIFY GROUP BELONGS TO PANELIST DEPARTMENT
        // ====================================================

        const checkSql = `
            SELECT
                group_id

            FROM \`groups\`

            WHERE
                group_id = ?
                AND
                department = ?

            LIMIT 1
        `;


        db.query(
            checkSql,
            [
                groupId,
                user.department
            ],
            (
                checkError,
                checkResult
            ) => {

                if (
                    checkError
                ) {

                    console.error(
                        "PANELIST GROUP BOOKMARK CHECK ERROR:",
                        checkError
                    );


                    return res.status(500).json({
                        success: false,
                        message:
                            "Failed to verify research group."
                    });

                }


                if (
                    checkResult.length ===
                    0
                ) {

                    return res.status(404).json({
                        success: false,
                        message:
                            "Research group not found."
                    });

                }


                // ============================================
                // SAVE BOOKMARK
                // ============================================

                const insertSql = `
                    INSERT IGNORE INTO
                        panelist_group_bookmarks
                    (
                        panelist_id,
                        group_id
                    )

                    VALUES (?, ?)
                `;


                db.query(
                    insertSql,
                    [
                        user.id,
                        groupId
                    ],
                    (insertError) => {

                        if (
                            insertError
                        ) {

                            console.error(
                                "ADD PANELIST GROUP BOOKMARK ERROR:",
                                insertError
                            );


                            return res.status(500).json({
                                success: false,
                                message:
                                    "Failed to save bookmark."
                            });

                        }


                        return res.json({
                            success: true,
                            bookmarked: true
                        });

                    }
                );

            }
        );

    }
);


// ============================================================
// PANELIST - REMOVE GROUP BOOKMARK
// ============================================================

app.delete(
    "/panelist/group-bookmarks/:groupId",
    isLoggedIn,
    (req, res) => {

        const user =
            req.session.user;


        const groupId =
            Number(
                req.params.groupId
            );


        if (
            !user ||
            user.role !== "Panelist"
        ) {

            return res.status(403).json({
                success: false,
                message:
                    "Only panelists can manage research group bookmarks."
            });

        }


        if (
            !Number.isInteger(
                groupId
            ) ||
            groupId <= 0
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Invalid research group ID."
            });

        }


        const sql = `
            DELETE FROM
                panelist_group_bookmarks

            WHERE
                panelist_id = ?
                AND
                group_id = ?
        `;


        db.query(
            sql,
            [
                user.id,
                groupId
            ],
            (error) => {

                if (
                    error
                ) {

                    console.error(
                        "REMOVE PANELIST GROUP BOOKMARK ERROR:",
                        error
                    );


                    return res.status(500).json({
                        success: false,
                        message:
                            "Failed to remove bookmark."
                    });

                }


                return res.json({
                    success: true,
                    bookmarked: false
                });

            }
        );

    }
);
app.get("/chairperson/manuscripts/:department", (req, res) => {
  const requestedDepartment = req.params.department;
  const userDepartment = req.session.user.department;

  // Only RD can access every department
  if (userDepartment !== "RD" && requestedDepartment !== userDepartment) {
    return res.status(403).json({
      message: "Access denied.",
    });
  }

  const sql = `
    SELECT
        g.group_id,
        g.title,
        g.created_at,
        g.year_level,
        g.block,
        CONCAT(u.first_name,' ',u.last_name) AS adviser,
        GROUP_CONCAT(
            CONCAT(s.first_name,' ',s.last_name)
            SEPARATOR ', '
        ) AS members
    FROM \`groups\` g
    LEFT JOIN users u
        ON g.adviser_id = u.id
    LEFT JOIN group_members gm
        ON g.group_id = gm.group_id
    LEFT JOIN users s
        ON gm.user_id = s.id
    WHERE g.department = ?
    GROUP BY g.group_id
    `;

  db.query(sql, [requestedDepartment], (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json([]);
    }

    res.json(result);
  });
});

app.delete("/chairperson/delete-manuscript/:groupId", (req, res) => {
  const groupId = req.params.groupId;
  const userDepartment = req.session.user.department;

  let sql;
  let params;

  if (userDepartment === "RD") {
    sql = `DELETE FROM \`groups\` WHERE group_id = ?`;
    params = [groupId];
  } else {
    sql = `
            DELETE FROM \`groups\`
            WHERE group_id = ?
            AND department = ?
        `;
    params = [groupId, userDepartment];
  }

  db.query(sql, params, (err, result) => {
    if (err) {
      console.log(err);
      return res.json({
        success: false,
        message: "Failed to delete manuscript.",
      });
    }

    if (result.affectedRows === 0) {
      return res.json({
        success: false,
        message: "Access denied or manuscript not found.",
      });
    }

    res.json({
      success: true,
      message: "Manuscript deleted successfully.",
    });
  });
});

app.post("/chairperson/update-group-info", (req, res) => {
  const userId = req.session.user?.id;
  const userDepartment = req.session.user?.department;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "Not logged in.",
    });
  }

  const {
    groupId,
    title,
    adviserId,
    members = [],
    accessUsers = [],
  } = req.body;

  if (!groupId) {
    return res.json({
      success: false,
      message: "Group ID is required.",
    });
  }

  db.query(
    `
        SELECT department
        FROM \`groups\`
        WHERE group_id = ?
        `,
    [groupId],
    (err, groupResult) => {
      if (err) {
        console.log(err);

        return res.status(500).json({
          success: false,
          message: "Database error while checking group.",
        });
      }

      if (groupResult.length === 0) {
        return res.json({
          success: false,
          message: "Group not found.",
        });
      }

      const groupDepartment = groupResult[0].department;

      if (userDepartment !== "RD" && userDepartment !== groupDepartment) {
        return res.status(403).json({
          success: false,
          message: "You are not allowed to edit this group.",
        });
      }

      function validateAdviser(callback) {
        if (!adviserId) {
          return callback(null);
        }

        db.query(
          `
                    SELECT id
                    FROM users
                    WHERE
                        id = ?
                        AND department = ?
                        AND role IN ('Panelist', 'Chairperson')
                    `,
          [adviserId, groupDepartment],
          (err, result) => {
            if (err) {
              return callback(err);
            }

            if (result.length === 0) {
              return res.json({
                success: false,
                message:
                  "Invalid adviser. The adviser must be a Panelist or Chairperson from the group's department.",
              });
            }

            callback(null);
          },
        );
      }

      function validateMembers(callback) {
        if (!members || members.length === 0) {
          return callback(null);
        }

        db.query(
          `
                    SELECT id
                    FROM users
                    WHERE
                        id IN (?)
                        AND department = ?
                        AND role = 'Student'
                    `,
          [members, groupDepartment],
          (err, result) => {
            if (err) {
              return callback(err);
            }

            if (result.length !== members.length) {
              return res.json({
                success: false,
                message:
                  "Invalid group members. All members must be Students from the group's department.",
              });
            }

            callback(null);
          },
        );
      }

      function validateAccessUsers(callback) {
        if (!accessUsers || accessUsers.length === 0) {
          return callback(null);
        }

        db.query(
          `
                    SELECT id
                    FROM users
                    WHERE
                        id IN (?)
                        AND department = ?
                        AND role IN ('Panelist', 'Chairperson')
                    `,
          [accessUsers, groupDepartment],
          (err, result) => {
            if (err) {
              return callback(err);
            }

            if (result.length !== accessUsers.length) {
              return res.json({
                success: false,
                message:
                  "Invalid access users. Only Panelists or Chairpersons from the group's department can be granted access.",
              });
            }

            callback(null);
          },
        );
      }

      validateAdviser((err) => {
        if (err) {
          console.log(err);

          return res.status(500).json({
            success: false,
            message: "Failed to validate adviser.",
          });
        }

        validateMembers((err) => {
          if (err) {
            console.log(err);

            return res.status(500).json({
              success: false,
              message: "Failed to validate group members.",
            });
          }

          validateAccessUsers((err) => {
            if (err) {
              console.log(err);

              return res.status(500).json({
                success: false,
                message: "Failed to validate access users.",
              });
            }

            db.query(
              `
                            UPDATE \`groups\`
                            SET
                                title = ?,
                                adviser_id = ?
                            WHERE group_id = ?
                            `,
              [title, adviserId || null, groupId],
              (err2) => {
                if (err2) {
                  console.log(err2);

                  return res.status(500).json({
                    success: false,
                    message: "Failed to update group information.",
                  });
                }

                db.query(
                  `
                                    DELETE FROM group_members
                                    WHERE group_id = ?
                                    `,
                  [groupId],
                  (err3) => {
                    if (err3) {
                      console.log(err3);

                      return res.status(500).json({
                        success: false,
                        message: "Failed to update group members.",
                      });
                    }

                    if (!members || members.length === 0) {
                      updateAccessUsers();
                      return;
                    }

                    const memberValues = members.map((memberId) => [
                      groupId,
                      memberId,
                    ]);

                    db.query(
                      `
                                            INSERT INTO group_members
                                            (group_id, user_id)
                                            VALUES ?
                                            `,
                      [memberValues],
                      (err4) => {
                        if (err4) {
                          console.log(err4);

                          return res.status(500).json({
                            success: false,
                            message: "Failed to save group members.",
                          });
                        }

                        updateAccessUsers();
                      },
                    );
                  },
                );

                function updateAccessUsers() {
                  db.query(
                    `
                                        DELETE FROM group_access_users
                                        WHERE group_id = ?
                                        `,
                    [groupId],
                    (err5) => {
                      if (err5) {
                        console.log(err5);

                        return res.status(500).json({
                          success: false,
                          message: "Failed to update access users.",
                        });
                      }

                      if (!accessUsers || accessUsers.length === 0) {
                        return res.json({
                          success: true,
                        });
                      }

                      const accessValues = accessUsers.map((userId) => [
                        groupId,
                        userId,
                      ]);

                      db.query(
                        `
                                                INSERT INTO group_access_users
                                                (group_id, user_id)
                                                VALUES ?
                                                `,
                        [accessValues],
                        (err6) => {
                          if (err6) {
                            console.log(err6);

                            return res.status(500).json({
                              success: false,
                              message: "Failed to save access users.",
                            });
                          }

                          return res.json({
                            success: true,
                          });
                        },
                      );
                    },
                  );
                }
              },
            );
          });
        });
      });
    },
  );
});

app.get("/chairperson/search-adviser", (req, res) => {
  const rawKeyword = String(req.query.keyword || "").trim();
  const department = req.query.department;

  if (!department) {
    return res.json([]);
  }

  if (rawKeyword.length < 4) {
    return res.json([]);
  }

  const keyword = `%${rawKeyword}%`;

  const sql = `
        SELECT
            id,
            CONCAT(first_name, ' ', last_name) AS name,
            email,
            department
        FROM users
        WHERE
            role IN ('Chairperson', 'Panelist')
            AND department = ?
            AND (
                CONCAT(first_name, ' ', last_name) LIKE ?
                OR email LIKE ?
            )
        LIMIT 10
    `;

  db.query(sql, [department, keyword, keyword], (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json([]);
    }

    res.json(result);
  });
});

app.get("/chairperson/search-members", (req, res) => {
  const rawKeyword = String(req.query.keyword || "").trim();
  const currentUserId = req.query.currentUserId;
  const department = req.query.department;

  if (!department) {
    return res.json([]);
  }

  if (rawKeyword.length < 4) {
    return res.json([]);
  }

  const keyword = `%${rawKeyword}%`;

  const sql = `
    SELECT
      u.id,
      CONCAT(u.first_name, ' ', u.last_name) AS name,
      u.email,
      u.department
    FROM users u
    WHERE
      u.role = 'Student'
      AND u.department = ?
      AND u.id != ?
      AND (
        u.first_name LIKE ?
        OR u.last_name LIKE ?
        OR u.email LIKE ?
      )
      AND NOT EXISTS (
        SELECT 1
        FROM group_members gm
        WHERE gm.user_id = u.id
      )
    LIMIT 10
  `;

  db.query(
    sql,
    [
      department,
      currentUserId,
      keyword,
      keyword,
      keyword
    ],
    (err, result) => {
      if (err) {
        console.log(err);
        return res.status(500).json([]);
      }

      res.json(result);
    }
  );
});

app.get("/chairperson/search-access-users", (req, res) => {
  const rawKeyword = String(req.query.keyword || "").trim();
  const department = req.query.department;

  if (!department) {
    return res.json([]);
  }

  if (rawKeyword.length < 4) {
    return res.json([]);
  }

  const keyword = `%${rawKeyword}%`;

  const sql = `
        SELECT
            id,
            CONCAT(first_name, ' ', last_name) AS name,
            email,
            department,
            role
        FROM users
        WHERE
            role IN ('Chairperson', 'Panelist')
            AND department = ?
            AND (
                CONCAT(first_name, ' ', last_name) LIKE ?
                OR email LIKE ?
            )
        LIMIT 10
    `;

  db.query(sql, [department, keyword, keyword], (err, result) => {
    if (err) {
      console.log("Search access users error:", err);

      return res.status(500).json([]);
    }

    res.json(result);
  });
});
//Manuscript
async function getOrCreateGroupDriveFolder(
  groupId,
  groupTitle
) {
  const [groups] =
    await db.promise().query(
      `
        SELECT
          google_drive_folder_id,
          google_drive_folder_url
        FROM \`groups\`
        WHERE group_id = ?
        LIMIT 1
      `,
      [groupId]
    );

  if (!groups.length) {
    throw new Error(
      "Research group not found."
    );
  }

  // Folder already exists.
  if (
    groups[0].google_drive_folder_id
  ) {
    return {
      folderId:
        groups[0]
          .google_drive_folder_id,

      folderUrl:
        groups[0]
          .google_drive_folder_url
    };
  }

  // Make sure Google authentication is ready.
  await oauth2Client.getAccessToken();

  const folderName =
    String(
      groupTitle ||
      `Research Group ${groupId}`
    ).trim();

  console.log(
    "Creating Google Drive folder:",
    folderName
  );

  const folderResponse =
    await drive.files.create({
      requestBody: {
        name: folderName,

        mimeType:
          "application/vnd.google-apps.folder",

        parents: [
          GOOGLE_FOLDER_ID
        ]
      },

      fields: "id,name"
    });

  const newFolderId =
    folderResponse.data.id;

  const newFolderUrl =
    `https://drive.google.com/drive/folders/${newFolderId}`;

  /*
   * Save only if the group still has
   * no folder.
   *
   * This also helps prevent duplicate
   * folders if two members upload at
   * nearly the same time.
   */
  const [updateResult] =
    await db.promise().query(
      `
        UPDATE \`groups\`

        SET
          google_drive_folder_id = ?,
          google_drive_folder_url = ?

        WHERE group_id = ?
        AND google_drive_folder_id IS NULL
      `,
      [
        newFolderId,
        newFolderUrl,
        groupId
      ]
    );

  // Another upload may have created
  // the folder first.
  if (
    updateResult.affectedRows === 0
  ) {
    const [currentGroup] =
      await db.promise().query(
        `
          SELECT
            google_drive_folder_id,
            google_drive_folder_url

          FROM \`groups\`

          WHERE group_id = ?

          LIMIT 1
        `,
        [groupId]
      );

    if (
      currentGroup.length &&
      currentGroup[0]
        .google_drive_folder_id
    ) {
      const existingFolderId =
        currentGroup[0]
          .google_drive_folder_id;

      /*
       * Delete the extra folder we
       * just created.
       */
      if (
        existingFolderId !==
        newFolderId
      ) {
        try {
          await drive.files.delete({
            fileId: newFolderId
          });
        }
        catch (error) {
          console.error(
            "Unable to remove duplicate Drive folder:",
            error.message
          );
        }
      }

      return {
        folderId:
          existingFolderId,

        folderUrl:
          currentGroup[0]
            .google_drive_folder_url
      };
    }
  }

  console.log(
    "Google Drive group folder created:",
    {
      groupId,
      folderName,
      folderId:
        newFolderId
    }
  );

  return {
    folderId:
      newFolderId,

    folderUrl:
      newFolderUrl
  };
}
app.get("/student/my-manuscripts", (req, res) => {
  const userId = req.session?.user?.id;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: "User session not found. Please log in again.",
    });
  }

  const sql = `
    SELECT
    g.group_id,
    g.title,
    m.manuscript_id,
    m.file_name,
    m.updated_at,
    m.paper_status,
    m.google_doc_url
FROM group_members gm

    JOIN \`groups\` g
        ON gm.group_id = g.group_id

    LEFT JOIN manuscripts m
        ON g.group_id = m.group_id

    WHERE gm.user_id = ?

    ORDER BY
    m.updated_at DESC,
    m.manuscript_id DESC
    `;

  db.query(sql, [userId], (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json([]);
    }

    res.json(result);
  });
});

app.put("/student/rename-manuscript", (req, res) => {
  const { manuscript_id, file_name } = req.body;

  const sql = `
        UPDATE manuscripts
        SET
            file_name=?
        WHERE manuscript_id=?
    `;

  db.query(sql, [file_name, manuscript_id], (err) => {
    if (err) {
      console.log(err);

      return res.json({
        success: false,
        message: "Unable to rename.",
      });
    }

    res.json({
      success: true,
      message: "Filename updated.",
    });
  });
});

const Manuscriptstorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.join(__dirname, "uploads/manuscript"));
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + "-" + file.originalname);
  },
});

const uploadManuscript = multer({
  storage: Manuscriptstorage,

  limits: {
    fileSize: 50 * 1024 * 1024
  },

  fileFilter: function (
    req,
    file,
    cb
  ) {
    const allowedExtensions =
      [".doc", ".docx"];

    const extension =
      path
        .extname(file.originalname)
        .toLowerCase();

    if (
      !allowedExtensions.includes(
        extension
      )
    ) {
      return cb(
        new Error(
          "Only .doc and .docx files are allowed."
        )
      );
    }

    cb(null, true);
  }
});
function handleManuscriptUpload(
  req,
  res,
  next
) {
  uploadManuscript.single("file")(
    req,
    res,
    function (error) {

      if (!error) {
        return next();
      }

      console.error(
        "MANUSCRIPT UPLOAD ERROR:",
        error
      );

      if (
        error.code ===
        "LIMIT_FILE_SIZE"
      ) {
        return res
          .status(400)
          .json({
            success: false,
            message:
              "The manuscript file must not exceed 50 MB."
          });
      }

      return res
        .status(400)
        .json({
          success: false,
          message:
            error.message ||
            "Unable to upload manuscript."
        });
    }
  );
}
const MAX_MANUSCRIPT_FILES = 10;

async function getGroupManuscriptCount(
  groupId
) {
  const [rows] =
    await db.promise().query(
      `
        SELECT COUNT(*) AS total
        FROM manuscripts
        WHERE group_id = ?
      `,
      [groupId]
    );

  return Number(
    rows[0]?.total || 0
  );
}
async function getGroupManuscriptCount(
  groupId
) {
  const [rows] =
    await db.promise().query(
      `
        SELECT COUNT(*) AS total
        FROM manuscripts
        WHERE group_id = ?
      `,
      [groupId]
    );

  return Number(
    rows[0]?.total || 0
  );
}
app.post(
  "/student/upload-manuscript",

  isLoggedIn,

  handleManuscriptUpload,

  async (req, res) => {

    const userId =
      req.session.user?.id;

    if (
      !userId ||
      req.session.user?.role !==
        "Student"
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message:
            "Student access required."
        });
    }

    if (!req.file) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Please choose a file."
        });
    }

    try {

      // ========================================
      // FIND THE STUDENT'S GROUP
      // ========================================

      const [groups] =
        await db.promise().query(
          `
            SELECT
              g.group_id,
              g.title,
              g.google_drive_folder_id,
              g.google_drive_folder_url

            FROM \`groups\` g

            INNER JOIN group_members gm
              ON gm.group_id =
                 g.group_id

            WHERE gm.user_id = ?

            LIMIT 1
          `,
          [userId]
        );


      if (!groups.length) {
        return res
          .status(400)
          .json({
            success: false,
            message:
              "You don't have a research group."
          });
      }


      const group =
        groups[0];

      const groupId =
        group.group_id;

      const title =
        group.title;

const manuscriptCount =
    await getGroupManuscriptCount(
        groupId
    );

if (
    manuscriptCount >=
    MAX_MANUSCRIPT_FILES
) {
    // Remove the temporary local upload
    if (
        req.file?.path
    ) {
        fs.unlink(
            req.file.path,
            () => {}
        );
    }

    return res
        .status(400)
        .json({
            success: false,
            message:
                "This research group has reached the maximum limit of 10 manuscript files."
        });
}
      // ========================================
      // LOCAL FILE
      // ========================================

      const filepath =
        path.join(
          __dirname,
          "uploads",
          "manuscript",
          req.file.filename
        );


      // ========================================
      // GET / CREATE GROUP DRIVE FOLDER
      // ========================================

      const driveFolder =
        await getOrCreateGroupDriveFolder(
          groupId,
          title
        );


      const groupFolderId =
        driveFolder.folderId;


      console.log(
        "Using group Drive folder:",
        {
          groupId,
          title,
          folderId:
            groupFolderId
        }
      );


      // ========================================
      // UPLOAD AND CONVERT TO GOOGLE DOC
      // ========================================

      await oauth2Client
        .getAccessToken();


      const driveResponse =
        await drive.files.create({

          requestBody: {

            name:
              req.file.originalname,

            /*
             * IMPORTANT:
             * Put the document inside
             * the GROUP folder,
             * not the main/root folder.
             */
            parents: [
              groupFolderId
            ],

            mimeType:
              "application/vnd.google-apps.document"
          },

          media: {

            mimeType:
              req.file.mimetype,

            body:
              fs.createReadStream(
                filepath
              )
          },

          fields:
            "id,name"
        });


      const googleDocId =
        driveResponse.data.id;


      const googleDocUrl =
        `https://docs.google.com/document/d/${googleDocId}/edit`;


      // ========================================
      // DOCUMENT PERMISSION
      // ========================================

      await drive.permissions.create({

        fileId:
          googleDocId,

        requestBody: {

          role:
            "writer",

          type:
            "anyone"
        }
      });


      console.log(
        "Google Drive manuscript uploaded:",
        {
          groupId,
          folderId:
            groupFolderId,
          googleDocId
        }
      );


      // ========================================
      // SAVE MANUSCRIPT TO DATABASE
      // ========================================

      const [insertResult] =
        await db.promise().query(
          `
            INSERT INTO manuscripts
            (
              group_id,
              title,
              file_name,
              uploaded_by,
              google_doc_id,
              google_doc_url
            )

            VALUES (?, ?, ?, ?, ?, ?)
          `,
          [
            groupId,
            title,
            req.file.originalname,
            userId,
            googleDocId,
            googleDocUrl
          ]
        );


      return res.json({

        success: true,

        message:
          "Manuscript uploaded successfully.",

        manuscript_id:
          insertResult.insertId,

        googleDocId,

        googleDocUrl,

        googleDriveFolderId:
          groupFolderId,

        googleDriveFolderUrl:
          driveFolder.folderUrl

      });

    }
    catch (error) {

      console.error(
        "STUDENT MANUSCRIPT UPLOAD ERROR:",
        error.response?.data ||
        error.message ||
        error
      );


      return res
        .status(500)
        .json({

          success: false,

          message:
            "Unable to upload manuscript to Google Drive. Please contact Research Department."

        });

    }

  }
);

app.post(
  "/chairperson/upload-manuscript",

  isLoggedIn,

  handleManuscriptUpload,

  requireChairpersonGroupAccess,

  async (req, res) => {
    const userId = req.session.user.id;

    const groupId = req.authorizedGroupId;

    if (!groupId) {
      return res.status(400).json({
        success: false,
        message: "Group ID is required.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please choose a file.",
      });
    }

    db.query(
      "SELECT title FROM \`groups\` WHERE group_id = ?",
      [groupId],
      async (err, groupResult) => {
        if (err) {
          console.log(err);

          return res.status(500).json({
            success: false,
            message: "Unable to find group.",
          });
        }

        if (groupResult.length === 0) {
          return res.status(404).json({
            success: false,
            message: "Group not found.",
          });
        }

        const title = groupResult[0].title;
const manuscriptCount =
    await getGroupManuscriptCount(
        groupId
    );

if (
    manuscriptCount >=
    MAX_MANUSCRIPT_FILES
) {
    if (
        req.file?.path
    ) {
        fs.unlink(
            req.file.path,
            () => {}
        );
    }

    return res
        .status(400)
        .json({
            success: false,
            message:
                "This research group has reached the maximum limit of 10 manuscript files."
        });
}
        const filepath = path.join(
          __dirname,
          "uploads",
          "manuscript",
          req.file.filename,
        );

        let googleDocId = null;
        let googleDocUrl = null;

        try {
  await oauth2Client.getAccessToken();

  // Get existing group folder,
  // or automatically create it.
  const driveFolder =
    await getOrCreateGroupDriveFolder(
      groupId,
      title
    );

  const groupFolderId =
    driveFolder.folderId;

  console.log(
    "CHAIRPERSON USING DRIVE FOLDER:",
    {
      groupId,
      title,
      groupFolderId
    }
  );

  const driveResponse =
    await drive.files.create({
      requestBody: {
        name:
          req.file.originalname,

        // Upload inside the
        // research group's folder.
        parents: [
          groupFolderId
        ],

        mimeType:
          "application/vnd.google-apps.document",
      },

      media: {
        mimeType:
          req.file.mimetype,

        body:
          fs.createReadStream(
            filepath
          ),
      },

      fields:
        "id,name,parents",
    });

  googleDocId =
    driveResponse.data.id;

  googleDocUrl =
    `https://docs.google.com/document/d/${googleDocId}/edit`;

  await drive.permissions.create({
    fileId:
      googleDocId,

    requestBody: {
      role:
        "writer",

      type:
        "anyone",
    },
  });

  console.log(
    "CHAIRPERSON GOOGLE DRIVE UPLOAD SUCCESS:",
    {
      groupId,
      groupFolderId,
      googleDocId
    }
  );

} catch (err) {

  console.error(
    "CHAIRPERSON GOOGLE DRIVE UPLOAD ERROR:",
    err.response?.data ||
    err.message ||
    err
  );

  return res
    .status(500)
    .json({
      success: false,

      message:
        "Unable to upload manuscript to Google Drive. Please contact Research Department.",
    });
}

        db.query(
          `
                    INSERT INTO manuscripts
                    (
                        group_id,
                        title,
                        file_name,
                        uploaded_by,
                        google_doc_id,
                        google_doc_url
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    `,
          [
            groupId,
            title,
            req.file.originalname,
            userId,
            googleDocId,
            googleDocUrl,
          ],
          (err2) => {
            if (err2) {
              console.log("Database insert error:", err2);

              return res.status(500).json({
                success: false,
                message: "Upload failed.",
              });
            }

            res.json({
              success: true,

              message: "Manuscript uploaded successfully.",

              googleDocUrl,
            });
          },
        );
      },
    );
  },
);

app.delete("/student/delete-manuscript/:id", async (req, res) => {
  const manuscriptId = req.params.id;

  db.query(
    "SELECT file_name, google_doc_id FROM manuscripts WHERE manuscript_id = ?",
    [manuscriptId],
    async (err, result) => {
      if (err) {
        console.log(err);
        return res.json({
          success: false,
          message: "Unable to delete manuscript.",
        });
      }

      if (result.length === 0) {
        return res.json({
          success: false,
          message: "Manuscript not found.",
        });
      }

      const filename = result[0].file_name;
      const googleDocId = result[0].google_doc_id;

      // Delete Google Drive document
      try {
        if (googleDocId) {
          await drive.files.delete({
            fileId: googleDocId,
          });

          console.log("Google Drive file deleted.");
        }
      } catch (err) {
        console.log("Google Drive delete failed:", err);
      }

      // Delete database record
      db.query(
        "DELETE FROM manuscripts WHERE manuscript_id = ?",
        [manuscriptId],
        (err2) => {
          if (err2) {
            console.log(err2);
            return res.json({
              success: false,
              message: "Unable to delete manuscript.",
            });
          }

          const filePath = path.join(
            __dirname,
            "uploads",
            "manuscript",
            filename,
          );

          fs.unlink(filePath, (err3) => {
            if (err3) {
              console.log("File already removed or not found.");
            }

            res.json({
              success: true,
              message: "Manuscript deleted successfully.",
            });
          });
        },
      );
    },
  );
});

app.get(
  "/chairperson/manuscript/:groupId",

  isLoggedIn,

  requireChairpersonGroupAccess,

  (req, res) => {
    const groupId = req.authorizedGroupId;

    const sql = `
            SELECT
                g.group_id,
                g.title,

                m.manuscript_id,
                m.file_name,
                m.updated_at,
                m.paper_status,
                m.google_doc_url

            FROM \`groups\` g

            LEFT JOIN manuscripts m
                ON g.group_id =
                   m.group_id

            WHERE
                g.group_id = ?

            ORDER BY
                m.version DESC
        `;

    db.query(sql, [groupId], (err, result) => {
      if (err) {
        console.error("Chairperson manuscript error:", err);

        return res.status(500).json({
          success: false,
          message: "Failed to load manuscript.",
        });
      }

      return res.json(result);
    });
  },
);

app.get("/panelist/manuscript/:groupId", (req, res) => {
  const groupId = req.params.groupId;
  const userId = req.session.user.id;

  db.query(
    `
        SELECT g.group_id
        FROM \`groups\` g
        LEFT JOIN group_access_users gau
            ON g.group_id = gau.group_id
            AND gau.user_id = ?
        WHERE
            g.group_id = ?
            AND (
                g.adviser_id = ?
                OR gau.user_id IS NOT NULL
            )
        `,
    [userId, groupId, userId],
    (err, permission) => {
      if (err) {
        console.log(err);
        return res.status(500).json([]);
      }

      const canEdit = permission.length > 0;

      const sql = `
                SELECT
                    g.group_id,
                    g.title,
                    m.manuscript_id,
                    m.file_name,
                    m.updated_at,
                    m.paper_status,
                    m.google_doc_url
                FROM \`groups\` g
                LEFT JOIN manuscripts m
                    ON g.group_id = m.group_id
                WHERE g.group_id = ?
                ORDER BY
    m.updated_at DESC,
    m.manuscript_id DESC
            `;

      db.query(sql, [groupId], (err2, result) => {
        if (err2) {
          console.log(err2);
          return res.status(500).json([]);
        }

        res.json({
          canEdit,
          manuscripts: result,
        });
      });
    },
  );
});

app.put("/panelist/update-paper-status", (req, res) => {
  const { groupId, paper_status } = req.body;
  const userId = req.session.user.id;

  // Check permission first
  db.query(
    `
        SELECT g.group_id
        FROM \`groups\` g
        LEFT JOIN group_access_users gau
            ON g.group_id = gau.group_id
            AND gau.user_id = ?
        WHERE
            g.group_id = ?
            AND (
                g.adviser_id = ?
                OR gau.user_id IS NOT NULL
            )
        `,
    [userId, groupId, userId],
    (err, permission) => {
      if (err) {
        console.log(err);
        return res.status(500).json({
          success: false,
        });
      }

      if (permission.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Access denied.",
        });
      }

      // User is allowed, update status
      const sql = `
                UPDATE manuscripts
                SET paper_status = ?
                WHERE group_id = ?
            `;

      db.query(sql, [paper_status, groupId], (err2) => {
        if (err2) {
          console.log(err2);

          return res.json({
            success: false,
            message: "Unable to update status.",
          });
        }

        res.json({
          success: true,
          message: "Status updated.",
        });
      });
    },
  );
});

app.post(
  "/panelist/upload-manuscript",
  handleManuscriptUpload,
  async (req, res) => {
    // Check login
    if (!req.session.user) {
      return res.status(401).json({
        success: false,
        message: "You must be logged in.",
      });
    }

    const userId = req.session.user.id;
    const groupId = req.body.groupId;

    if (!groupId) {
      return res.status(400).json({
        success: false,
        message: "Group ID is required.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "No file uploaded.",
      });
    }

    // Check if adviser or authorized panelist
    db.query(
      `
            SELECT
                g.group_id,
                g.title
            FROM \`groups\` g
            LEFT JOIN group_access_users gau
                ON g.group_id = gau.group_id
                AND gau.user_id = ?
            WHERE
                g.group_id = ?
                AND (
                    g.adviser_id = ?
                    OR gau.user_id IS NOT NULL
                )
            `,
      [userId, groupId, userId],
      async (err, accessResult) => {
        if (err) {
          console.error("Permission check error:", err);

          return res.status(500).json({
            success: false,
            message: "Permission check failed.",
          });
        }

        if (accessResult.length === 0) {
          // Delete uploaded local file
          if (req.file && req.file.path) {
            fs.unlink(req.file.path, () => {});
          }

          return res.status(403).json({
            success: false,
            message: "You do not have permission to upload a manuscript.",
          });
        }

        const title = accessResult[0].title;
const manuscriptCount =
    await getGroupManuscriptCount(
        groupId
    );

if (
    manuscriptCount >=
    MAX_MANUSCRIPT_FILES
) {
    if (
        req.file?.path
    ) {
        fs.unlink(
            req.file.path,
            () => {}
        );
    }

    return res
        .status(400)
        .json({
            success: false,
            message:
                "This research group has reached the maximum limit of 10 manuscript files."
        });
}
        const filepath = path.join(
          __dirname,
          "uploads",
          "manuscript",
          req.file.filename,
        );

        let googleDocId = null;
        let googleDocUrl = null;

       // ========================================
// UPLOAD TO GROUP GOOGLE DRIVE FOLDER
// ========================================

try {
  await oauth2Client.getAccessToken();

  // Find the group's Drive folder.
  // Create it automatically if
  // this is the group's first upload.
  const driveFolder =
    await getOrCreateGroupDriveFolder(
      groupId,
      title
    );

  const groupFolderId =
    driveFolder.folderId;

  console.log(
    "PANELIST USING DRIVE FOLDER:",
    {
      groupId,
      title,
      groupFolderId
    }
  );

  const driveResponse =
    await drive.files.create({
      requestBody: {
        name:
          req.file.originalname,

        // IMPORTANT:
        // Upload to group folder.
        parents: [
          groupFolderId
        ],

        mimeType:
          "application/vnd.google-apps.document",
      },

      media: {
        mimeType:
          req.file.mimetype,

        body:
          fs.createReadStream(
            filepath
          ),
      },

      fields:
        "id,name,parents",
    });

  googleDocId =
    driveResponse.data.id;

  googleDocUrl =
    `https://docs.google.com/document/d/${googleDocId}/edit`;

  await drive.permissions.create({
    fileId:
      googleDocId,

    requestBody: {
      role:
        "writer",

      type:
        "anyone",
    },
  });

  console.log(
    "PANELIST GOOGLE DRIVE UPLOAD SUCCESS:",
    {
      groupId,
      groupFolderId,
      googleDocId
    }
  );

} catch (driveError) {

  console.error(
    "PANELIST GOOGLE DRIVE UPLOAD ERROR:",
    driveError.response?.data ||
    driveError.message ||
    driveError
  );

  fs.unlink(
    filepath,
    () => {}
  );

  return res
    .status(500)
    .json({
      success: false,

      message:
        "Unable to upload manuscript to Google Drive. Please contact Research Department.",
    });
}

        // Save manuscript to database
        db.query(
          `
                    INSERT INTO manuscripts
                    (
                        group_id,
                        title,
                        file_name,
                        uploaded_by,
                        google_doc_id,
                        google_doc_url
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    `,
          [
            groupId,
            title,
            req.file.originalname,
            userId,
            googleDocId,
            googleDocUrl,
          ],
          (err2) => {
            if (err2) {
              console.error("Database insert error:", err2);

              return res.status(500).json({
                success: false,
                message: "Failed to save manuscript.",
              });
            }

            res.json({
              success: true,
              message: "Manuscript uploaded successfully.",
              googleDocUrl,
            });
          },
        );
      },
    );
  },
);

app.delete("/panelist/delete-manuscript/:id", async (req, res) => {
  // Check login
  if (!req.session.user) {
    return res.status(401).json({
      success: false,
      message: "You must be logged in.",
    });
  }

  const userId = req.session.user.id;
  const manuscriptId = req.params.id;

  // Get manuscript and verify panelist has access to its group
  db.query(
    `
        SELECT
            m.file_name,
            m.google_doc_id,
            m.group_id
        FROM manuscripts m
        JOIN \`groups\` g
            ON m.group_id = g.group_id
        LEFT JOIN group_access_users gau
            ON g.group_id = gau.group_id
            AND gau.user_id = ?
        WHERE
            m.manuscript_id = ?
            AND (
                g.adviser_id = ?
                OR gau.user_id IS NOT NULL
            )
        LIMIT 1
        `,
    [userId, manuscriptId, userId],
    async (err, result) => {
      if (err) {
        console.error("Delete permission check error:", err);

        return res.status(500).json({
          success: false,
          message: "Unable to delete manuscript.",
        });
      }

      // No manuscript or no permission
      if (result.length === 0) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to delete this manuscript.",
        });
      }

      const filename = result[0].file_name;
      const googleDocId = result[0].google_doc_id;

      // ==========================================
      // DELETE GOOGLE DRIVE DOCUMENT
      // ==========================================

      try {
        if (googleDocId) {
          await drive.files.delete({
            fileId: googleDocId,
          });

          console.log("Google Drive manuscript deleted.");
        }
      } catch (driveError) {
        console.error("Google Drive delete failed:", driveError);

        // Continue deleting DB/local file
        // even if Google Drive deletion fails
      }

      // ==========================================
      // DELETE DATABASE RECORD
      // ==========================================

      db.query(
        `
                DELETE FROM manuscripts
                WHERE manuscript_id = ?
                `,
        [manuscriptId],
        (err2) => {
          if (err2) {
            console.error("Database delete error:", err2);

            return res.status(500).json({
              success: false,
              message: "Unable to delete manuscript.",
            });
          }

          // ==========================================
          // DELETE LOCAL UPLOADED FILE
          // ==========================================

          if (!filename) {
            return res.json({
              success: true,
              message: "Manuscript deleted successfully.",
            });
          }

          const filePath = path.join(
            __dirname,
            "uploads",
            "manuscript",
            filename,
          );

          fs.unlink(filePath, (err3) => {
            if (err3) {
              console.log(
                "Local file already removed or not found:",
                err3.message,
              );
            } else {
              console.log("Local manuscript file deleted.");
            }

            return res.json({
              success: true,
              message: "Manuscript deleted successfully.",
            });
          });
        },
      );
    },
  );
});

app.put("/panelist/rename-manuscript", (req, res) => {
  // Check login
  if (!req.session.user) {
    return res.status(401).json({
      success: false,
      message: "You must be logged in.",
    });
  }

  const userId = req.session.user.id;
  const { manuscript_id, file_name } = req.body;

  if (!manuscript_id || !file_name || !file_name.trim()) {
    return res.status(400).json({
      success: false,
      message: "Invalid manuscript or filename.",
    });
  }

  db.query(
    `
        SELECT m.manuscript_id
        FROM manuscripts m
        JOIN \`groups\` g
            ON m.group_id = g.group_id
        LEFT JOIN group_access_users gau
            ON g.group_id = gau.group_id
            AND gau.user_id = ?
        WHERE
            m.manuscript_id = ?
            AND (
                g.adviser_id = ?
                OR gau.user_id IS NOT NULL
            )
        LIMIT 1
        `,
    [userId, manuscript_id, userId],
    (err, result) => {
      if (err) {
        console.error("Rename permission error:", err);

        return res.status(500).json({
          success: false,
          message: "Permission check failed.",
        });
      }

      if (result.length === 0) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to rename this manuscript.",
        });
      }

      db.query(
        `
                UPDATE manuscripts
                SET file_name = ?
                WHERE manuscript_id = ?
                `,
        [file_name.trim(), manuscript_id],
        (err2) => {
          if (err2) {
            console.error("Rename error:", err2);

            return res.status(500).json({
              success: false,
              message: "Unable to rename manuscript.",
            });
          }

          res.json({
            success: true,
            message: "Filename updated successfully.",
          });
        },
      );
    },
  );
});

app.get("/panelist/open-google-doc/:manuscriptId", (req, res) => {
  const manuscriptId = req.params.manuscriptId;
  const userId = req.session.user.id;

  const sql = `
        SELECT
            m.google_doc_url,
            g.group_id
        FROM manuscripts m
        JOIN \`groups\` g
            ON m.group_id = g.group_id
        LEFT JOIN group_access_users gau
            ON g.group_id = gau.group_id
            AND gau.user_id = ?
        WHERE
            m.manuscript_id = ?
            AND (
                g.adviser_id = ?
                OR gau.user_id IS NOT NULL
            )
        LIMIT 1
    `;

  db.query(sql, [userId, manuscriptId, userId], (err, result) => {
    if (err) {
      console.log(err);

      return res.status(500).json({
        success: false,
      });
    }

    if (result.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Access denied.",
      });
    }

    res.json({
      success: true,
      url: result[0].google_doc_url,
    });
  });
});

app.put(
  "/chairperson/update-paper-status",

  isLoggedIn,

  requireChairpersonGroupAccess,

  (req, res) => {
    const groupId = req.authorizedGroupId;

    const { paper_status } = req.body;

    if (!paper_status || !paper_status.trim()) {
      return res.status(400).json({
        success: false,
        message: "Paper status is required.",
      });
    }

    const sql = `
            UPDATE manuscripts

            SET paper_status = ?

            WHERE group_id = ?
        `;

    db.query(sql, [paper_status.trim(), groupId], (err) => {
      if (err) {
        console.error("Chairperson paper status error:", err);

        return res.status(500).json({
          success: false,
          message: "Unable to update status.",
        });
      }

      return res.json({
        success: true,
        message: "Status updated successfully.",
      });
    });
  },
);

app.get("/student/dashboard-manuscript", (req, res) => {
    const userId = req.session?.user?.id;

    if (!userId) {
        return res.status(401).json({
            success: false,
            message: "Unauthorized"
        });
    }

    const sql = `
        SELECT
            g.group_id,
            g.title AS research_title,

            m.manuscript_id,
            m.file_name,
            m.paper_status,
            m.updated_at

        FROM \`groups\` g

        INNER JOIN group_members gm
            ON gm.group_id = g.group_id

        LEFT JOIN manuscripts m
            ON m.group_id = g.group_id

        WHERE gm.user_id = ?

        ORDER BY
            m.updated_at DESC,
            m.manuscript_id DESC

        LIMIT 1
    `;

    db.query(
        sql,
        [userId],
        (err, results) => {

            if (err) {
                console.error(
                    "DASHBOARD MANUSCRIPT ERROR:",
                    err
                );

                return res.status(500).json({
                    success: false,
                    message: "Database error"
                });
            }


            /* Student has no research group */
            if (results.length === 0) {
                return res.json({
                    success: true,
                    hasGroup: false,
                    hasManuscript: false,
                    research_title: null,
                    paper_status: null
                });
            }


            const row = results[0];


            return res.json({
                success: true,

                hasGroup: true,

                hasManuscript:
                    !!row.manuscript_id,

                research_title:
                    row.research_title,

                manuscript_id:
                    row.manuscript_id || null,

                file_name:
                    row.file_name || null,

                paper_status:
                    row.paper_status || null
            });

        }
    );
});

app.delete(
  "/chairperson/deletee-manuscript/:id",

  isLoggedIn,

  requireChairpersonManuscriptAccess,

  async (req, res) => {
    const manuscript = req.authorizedManuscript;

    const manuscriptId = manuscript.manuscript_id;

    const googleDocId = manuscript.google_doc_id;

    try {
      if (googleDocId) {
        await drive.files.delete({
          fileId: googleDocId,
        });
      }
    } catch (error) {
      console.error("Google Drive delete error:", error);

      /*
       * Continue with database deletion.
       */
    }

    db.query(
      `
            DELETE FROM manuscripts
            WHERE manuscript_id = ?
            `,
      [manuscriptId],
      (err) => {
        if (err) {
          console.error("Chairperson manuscript delete error:", err);

          return res.status(500).json({
            success: false,
            message: "Unable to delete manuscript.",
          });
        }

        return res.json({
          success: true,
          message: "Manuscript deleted successfully.",
        });
      },
    );
  },
);
app.put(
  "/chairperson/rename-manuscript",

  isLoggedIn,

  requireChairpersonManuscriptAccess,

  (req, res) => {
    const manuscriptId = req.authorizedManuscript.manuscript_id;

    const { file_name } = req.body;

    if (!file_name || !file_name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Filename is required.",
      });
    }

    db.query(
      `
            UPDATE manuscripts

            SET file_name = ?

            WHERE manuscript_id = ?
            `,
      [file_name.trim(), manuscriptId],
      (err) => {
        if (err) {
          console.error("Chairperson rename error:", err);

          return res.status(500).json({
            success: false,
            message: "Unable to rename manuscript.",
          });
        }

        return res.json({
          success: true,
          message: "Filename updated successfully.",
        });
      },
    );
  },
);

async function panelistHasGroupAccess(userId, groupId) {
  try {
    const [rows] = await db.promise().query(
      `
                SELECT
                    g.group_id

                FROM \`groups\` g

                LEFT JOIN group_access_users gau
                    ON gau.group_id = g.group_id
                    AND gau.user_id = ?

                WHERE
                    g.group_id = ?

                    AND (
                        g.adviser_id = ?
                        OR gau.user_id IS NOT NULL
                    )

                LIMIT 1
                `,
      [userId, groupId, userId],
    );

    return rows.length > 0;
  } catch (error) {
    console.error("PANELIST HAS GROUP ACCESS ERROR:", {
      userId,
      groupId,
      message: error.message,
      code: error.code,
    });

    throw error;
  }
}
async function panelistHasDefenseRecordAccess(userId, defenseRecordId) {
  const [rows] = await db.promise().query(
    `
            SELECT
                dr.defense_record_id

            FROM defense_records dr

            INNER JOIN \`groups\` g
                ON g.group_id =
                   dr.group_id

            LEFT JOIN group_access_users gau
                ON gau.group_id =
                   g.group_id
                AND gau.user_id = ?

            WHERE
                dr.defense_record_id = ?

                AND (
                    g.adviser_id = ?
                    OR gau.user_id IS NOT NULL
                )

            LIMIT 1
            `,
    [userId, defenseRecordId, userId],
  );

  return rows.length > 0;
}

async function requirePanelistDefenseRecordAccess(req, res, next) {
  try {
    if (!req.session || !req.session.user) {
      return res.status(401).json({
        success: false,
        message: "You must be logged in.",
      });
    }

    if (req.session.user.role !== "Panelist") {
      return res.status(403).json({
        success: false,
        message: "Panelist access only.",
      });
    }

    const defenseRecordId = Number(req.params.defenseRecordId || req.params.id);

    if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid defense record ID.",
      });
    }

    const allowed = await panelistHasDefenseRecordAccess(
      req.session.user.id,
      defenseRecordId,
    );

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message:
          "Only the adviser or an authorized panelist can access this defense.",
      });
    }

    next();
  } catch (error) {
    console.error("PANELIST DEFENSE ACCESS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify defense access.",
    });
  }
}
async function requirePanelistGroupAccess(req, res, next) {
  try {
    /* ==========================================
           SESSION
        ========================================== */

    if (!req.session || !req.session.user) {
      return res.status(401).json({
        success: false,
        message: "You must be logged in.",
      });
    }

    /* ==========================================
           ROLE
        ========================================== */

    if (req.session.user.role !== "Panelist") {
      return res.status(403).json({
        success: false,
        message: "Panelist access only.",
      });
    }

    /* ==========================================
           USER
        ========================================== */

    const userId = Number(req.session.user.id);

    /* ==========================================
           GROUP ID
        ========================================== */

    const groupId = Number(
      req.params.groupId || req.body.groupId || req.query.groupId,
    );

    if (!Number.isInteger(groupId) || groupId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID.",
      });
    }

    /* ==========================================
           CHECK ACCESS
        ========================================== */

    const hasAccess = await panelistHasGroupAccess(userId, groupId);

    if (!hasAccess) {
      console.log("PANELIST GROUP ACCESS DENIED:", {
        userId,
        groupId,
      });

      return res.status(403).json({
        success: false,
        message:
          "Only the adviser or an authorized panelist can access this research group.",
      });
    }

    /* ==========================================
           SAVE AUTHORIZED GROUP
        ========================================== */

    req.authorizedGroupId = groupId;

    console.log("PANELIST GROUP ACCESS GRANTED:", {
      userId,
      groupId,
    });

    next();
  } catch (error) {
    console.error("PANELIST GROUP ACCESS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify group access.",
    });
  }
}
// ============================================================
// DEFENSE SESSION PARTICIPANT ACCESS
// Chairperson:
//   RD = all departments
//   Department Chairperson = own department
//
// Panelist:
//   Adviser or group_access_users only
// ============================================================

async function requireDefenseSessionParticipantAccess(
  req,
  res,
  next,
) {
  try {
    const user =
      req.session?.user;

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "You must be logged in.",
      });
    }

    if (
      user.role !== "Chairperson" &&
      user.role !== "Panelist"
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Only a Chairperson or authorized Panelist can access this defense session.",
      });
    }

const defenseRecordId =
  Number(
    req.params.defenseRecordId ||
    req.body.defenseRecordId ||
    req.body.defense_record_id
  );

    if (
      !Number.isInteger(defenseRecordId) ||
      defenseRecordId <= 0
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid defense record ID.",
      });
    }

    const [rows] =
      await db.promise().query(
        `
        SELECT
            defense_record_id,
            group_id,
            status
        FROM defense_records
        WHERE defense_record_id = ?
        LIMIT 1
        `,
        [defenseRecordId],
      );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message:
          "Defense record not found.",
      });
    }

    const defense =
      rows[0];

    let allowed =
      false;

    if (
      user.role ===
      "Chairperson"
    ) {
      allowed =
        await verifyChairpersonGroupAccess(
          req,
          Number(
            defense.group_id,
          ),
        );
    }

    if (
      user.role ===
      "Panelist"
    ) {
      allowed =
        await panelistHasDefenseRecordAccess(
          Number(user.id),
          defenseRecordId,
        );
    }

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message:
          "You do not have permission to access this defense session.",
      });
    }

    req.authorizedDefenseRecordId =
      defenseRecordId;

    req.authorizedDefenseGroupId =
      Number(
        defense.group_id,
      );

    req.authorizedDefenseStatus =
      defense.status;

    next();
  } catch (error) {
    console.error(
      "DEFENSE SESSION ACCESS ERROR:",
      error,
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to verify defense session access.",
    });
  }
}
//defense report
const defenseStorage =
  multer.diskStorage({
    destination: (
      req,
      file,
      cb
    ) => {
      cb(
        null,
        "uploads/defense"
      );
    },

    filename: (
      req,
      file,
      cb
    ) => {
      const uniqueName =
        Date.now() +
        "_" +
        file.originalname;

      cb(
        null,
        uniqueName
      );
    },
  });

const defenseUpload =
  multer({
    storage:
      defenseStorage,
  });

// ============================================================
// FINAL ANNOTATED PDF UPLOAD
// ============================================================

const annotatedPdfUpload =
  multer({
    storage:
      multer.memoryStorage(),

    limits: {
      fileSize:
        100 *
        1024 *
        1024,
    },

    fileFilter:
      (
        req,
        file,
        callback
      ) => {
        if (
          file.mimetype !==
          "application/pdf"
        ) {
          return callback(
            new Error(
              "Only PDF files are allowed."
            )
          );
        }

        callback(
          null,
          true
        );
      },
  });

// ============================================================
// JOIN DEFENSE SESSION
// ============================================================
// ============================================================
// JOIN DEFENSE SESSION
// ============================================================

app.post(
  "/defense/session/:defenseRecordId/join",

  isLoggedIn,

  requireDefenseSessionParticipantAccess,

  async (req, res) => {
    try {
      const defenseRecordId =
        req.authorizedDefenseRecordId;

      const user =
        req.session.user;

      // New participants cannot enter
      // after finalization has started.
      if (
        req.authorizedDefenseStatus !==
        "ONGOING"
      ) {
        return res.status(409).json({
          success: false,
          message:
            "This defense is no longer accepting participants.",
        });
      }

      await db.promise().query(
        `
        INSERT INTO defense_session_participants
        (
            defense_record_id,
            user_id,
            role,
            sync_state,
            joined_at,
            last_seen_at,
            synced_at
        )

        VALUES
        (
            ?,
            ?,
            ?,
            'ACTIVE',
            CURRENT_TIMESTAMP(3),
            CURRENT_TIMESTAMP(3),
            NULL
        )

        ON DUPLICATE KEY UPDATE
            role =
                VALUES(role),

            sync_state =
                'ACTIVE',

            last_seen_at =
                CURRENT_TIMESTAMP(3),

            synced_at =
                NULL
        `,
        [
          defenseRecordId,
          user.id,
          user.role,
        ],
      );

      return res.json({
        success: true,

        defenseRecordId,

        status: "ONGOING",

        message:
          "Defense participant registered.",
      });
    } catch (error) {
      console.error(
        "JOIN DEFENSE SESSION ERROR:",
        error,
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to join defense session.",
      });
    }
  },
);
// ============================================================
// DEFENSE PARTICIPANT HEARTBEAT
// ============================================================

app.post(
  "/defense/session/:defenseRecordId/heartbeat",

  isLoggedIn,

  requireDefenseSessionParticipantAccess,

  async (req, res) => {
    try {
      const defenseRecordId =
        req.authorizedDefenseRecordId;

      const userId =
        Number(
          req.session.user.id,
        );

      const [result] =
        await db.promise().query(
          `
          UPDATE defense_session_participants

          SET
              last_seen_at =
                  CURRENT_TIMESTAMP(3)

          WHERE
              defense_record_id = ?
              AND user_id = ?
          `,
          [
            defenseRecordId,
            userId,
          ],
        );

      if (
        result.affectedRows === 0
      ) {
        return res.status(404).json({
          success: false,
          message:
            "Participant is not registered in this defense.",
        });
      }

      return res.json({
        success: true,
      });
    } catch (error) {
      console.error(
        "DEFENSE HEARTBEAT ERROR:",
        error,
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to update participant heartbeat.",
      });
    }
  },
);
// ============================================================
// CURRENT DEFENSE SESSION STATE
// ============================================================

app.get(
  "/defense/session/:defenseRecordId/state",

  isLoggedIn,

  requireDefenseSessionParticipantAccess,

  async (req, res) => {
    try {
      const defenseRecordId =
        req.authorizedDefenseRecordId;

      const [defenseRows] =
        await db.promise().query(
          `
          SELECT
              defense_record_id,
              group_id,
              status
          FROM defense_records
          WHERE defense_record_id = ?
          LIMIT 1
          `,
          [defenseRecordId],
        );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message:
            "Defense record not found.",
        });
      }

      const [participants] =
        await db.promise().query(
          `
          SELECT
              dsp.user_id,
              dsp.role,
              dsp.sync_state,
              dsp.joined_at,
              dsp.last_seen_at,
              dsp.synced_at,
              dsp.pending_writes,

              u.first_name,
              u.last_name

          FROM defense_session_participants dsp

          INNER JOIN users u
              ON u.id =
                 dsp.user_id

          WHERE
              dsp.defense_record_id = ?

          ORDER BY
              dsp.joined_at ASC
          `,
          [defenseRecordId],
        );

      return res.json({
        success: true,

        defenseRecordId,

        status:
          defenseRows[0].status,

        participants,
      });
    } catch (error) {
      console.error(
        "DEFENSE STATE ERROR:",
        error,
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to load defense session state.",
      });
    }
  },
);
// ============================================================
// PARTICIPANT FINISHED SYNCHRONIZATION
// ============================================================

app.post(
  "/defense/session/:defenseRecordId/synced",

  isLoggedIn,

  requireDefenseSessionParticipantAccess,

  async (req, res) => {
    try {
      const defenseRecordId =
        req.authorizedDefenseRecordId;

      const userId =
        Number(
          req.session.user.id
        );

      if (
        req.authorizedDefenseStatus !==
        "FINALIZING"
      ) {
        return res.status(409).json({
          success: false,
          message:
            "The defense is not currently finalizing.",
        });
      }

      const [participantRows] =
        await db.promise().query(
          `
          SELECT
              sync_state,
              pending_writes
          FROM defense_session_participants
          WHERE
              defense_record_id = ?
              AND user_id = ?
          LIMIT 1
          `,
          [
            defenseRecordId,
            userId,
          ]
        );

      if (!participantRows.length) {
        return res.status(404).json({
          success: false,
          message:
            "Participant was not registered.",
        });
      }

      const currentSyncState =
        participantRows[0].sync_state;

      const pendingWrites =
        Number(
          participantRows[0]
            .pending_writes || 0
        );

      if (
        currentSyncState ===
        "SYNCED"
      ) {
        return res.json({
          success: true,
          alreadySynced: true,
          message:
            "Participant is already synchronized.",
        });
      }

      if (
        currentSyncState !==
        "FLUSHING"
      ) {
        return res.status(409).json({
          success: false,
          message:
            "This participant is not ready to synchronize.",
        });
      }

      // ==========================================
      // COMMENTS / ANNOTATIONS MUST STILL FINISH
      // AUDIO IS NOT CHECKED HERE
      // ==========================================

      if (pendingWrites > 0) {
        return res.status(409).json({
          success: false,

          code:
            "DEFENSE_WRITES_PENDING",

          message:
            `${pendingWrites} defense write(s) are still being saved.`,
        });
      }

      const [result] =
        await db.promise().query(
          `
          UPDATE defense_session_participants
          SET
              sync_state = 'SYNCED',
              synced_at =
                  CURRENT_TIMESTAMP(3),
              last_seen_at =
                  CURRENT_TIMESTAMP(3)
          WHERE
              defense_record_id = ?
              AND user_id = ?
              AND sync_state = 'FLUSHING'
              AND pending_writes = 0
          `,
          [
            defenseRecordId,
            userId,
          ]
        );

      if (
        result.affectedRows === 0
      ) {
        return res.status(409).json({
          success: false,
          message:
            "Participant synchronization state changed.",
        });
      }

      return res.json({
        success: true,
        message:
          "Participant synchronized.",
      });

    } catch (error) {
      console.error(
        "DEFENSE PARTICIPANT SYNC ERROR:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to synchronize participant.",
      });
    }
  }
);

// ============================================================
// LEAVE DEFENSE SESSION
// ============================================================

app.post(
  "/defense/session/:defenseRecordId/leave",

  isLoggedIn,

  requireDefenseSessionParticipantAccess,

  async (req, res) => {
    const defenseRecordId =
  req.authorizedDefenseRecordId;

const userId =
  Number(req.session.user.id);

if (
  req.authorizedDefenseStatus ===
  "FINALIZING"
) {
  const [participantRows] =
    await db.promise().query(
      `
      SELECT
          sync_state
      FROM defense_session_participants
      WHERE
          defense_record_id = ?
          AND user_id = ?
      LIMIT 1
      `,
      [
        defenseRecordId,
        userId,
      ],
    );

  if (
    !participantRows.length ||
    participantRows[0].sync_state !==
      "SYNCED"
  ) {
    return res.status(409).json({
      success: false,
      message:
        "Please wait for this device to finish synchronizing before leaving.",
    });
  }
}
    try {
      await db.promise().query(
        
        `
        UPDATE defense_session_participants

        SET
            sync_state = 'LEFT',

            last_seen_at =
                CURRENT_TIMESTAMP(3)

        WHERE
            defense_record_id = ?
            AND user_id = ?
        `,
[
  defenseRecordId,
  userId,
],
      );

      return res.json({
        success: true,
      });
    } catch (error) {
      console.error(
        "LEAVE DEFENSE SESSION ERROR:",
        error,
      );

      return res.status(500).json({
        success: false,
        message:
          "Unable to leave defense session.",
      });
    }
  },
);
// ============================================================
// BEGIN DEFENSE FINALIZATION
// ============================================================

app.post(
  "/chairperson/begin-defense-finalization",

  isLoggedIn,

  requireChairpersonGroupAccess,

  async (req, res) => {
    try {
      const groupId =
        Number(
          req.authorizedGroupId,
        );

      const defenseRecordId =
        Number(
          req.body.defenseRecordId,
        );

      if (
        !Number.isInteger(
          defenseRecordId,
        ) ||
        defenseRecordId <= 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Invalid defense record ID.",
        });
      }

      const [rows] =
        await db.promise().query(
          `
          SELECT
              defense_record_id,
              status

          FROM defense_records

          WHERE
              defense_record_id = ?
              AND group_id = ?

          LIMIT 1
          `,
          [
            defenseRecordId,
            groupId,
          ],
        );

      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message:
            "Defense record not found.",
        });
      }

      if (
        rows[0].status ===
        "FINALIZING"
      ) {
        return res.json({
          success: true,
          alreadyFinalizing: true,
          status: "FINALIZING",
        });
      }

      if (
        rows[0].status !==
        "ONGOING"
      ) {
        return res.status(409).json({
          success: false,
          message:
            "Only an ongoing defense can be finalized.",
        });
      }

      const [updateResult] =
        await db.promise().query(
          `
          UPDATE defense_records

          SET
              status = 'FINALIZING'

          WHERE
              defense_record_id = ?
              AND group_id = ?
              AND status = 'ONGOING'
          `,
          [
            defenseRecordId,
            groupId,
          ],
        );

      if (
        updateResult.affectedRows === 0
      ) {
        return res.status(409).json({
          success: false,
          message:
            "Defense finalization could not be started.",
        });
      }

      // Make sure the Chairperson who pressed Complete
      // also participates in final synchronization.
      await db.promise().query(
        `
        INSERT INTO defense_session_participants
        (
            defense_record_id,
            user_id,
            role,
            sync_state,
            joined_at,
            last_seen_at
        )

        VALUES
        (
            ?,
            ?,
            'Chairperson',
            'FLUSHING',
            CURRENT_TIMESTAMP(3),
            CURRENT_TIMESTAMP(3)
        )

        ON DUPLICATE KEY UPDATE
            role =
                'Chairperson',

            sync_state =
                'FLUSHING',

            synced_at =
                NULL,

            last_seen_at =
                CURRENT_TIMESTAMP(3)
        `,
        [
          defenseRecordId,
          req.session.user.id,
        ],
      );
await db.promise().query(
  `
  UPDATE defense_session_participants
  SET
      sync_state = 'LEFT'
  WHERE
      defense_record_id = ?
      AND sync_state = 'ACTIVE'
      AND pending_writes = 0
      AND last_seen_at <
          CURRENT_TIMESTAMP(3) - INTERVAL 60 SECOND
  `,
  [defenseRecordId]
);

      // Tell every currently participating browser
      // that it now needs to finish synchronization.
      await db.promise().query(
        `
        UPDATE defense_session_participants

        SET
            sync_state = 'FLUSHING',
            synced_at = NULL

        WHERE
            defense_record_id = ?
            AND sync_state = 'ACTIVE'
        `,
        [defenseRecordId],
      );

      return res.json({
        success: true,

        defenseRecordId,

        status: "FINALIZING",

        message:
          "Defense finalization started.",
      });
    } catch (error) {
      console.error(
        "BEGIN DEFENSE FINALIZATION ERROR:",
        error,
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to begin defense finalization.",
      });
    }
  },
);
app.post(
  "/student/upload-defense-manuscript",

  isLoggedIn,

  // ==========================================
  // START UPLOAD TIMER BEFORE MULTER
  // ==========================================
  (req, res, next) => {

    req.uploadStartedAt =
      Date.now();

    console.log(
      "===================================="
    );

    console.log(
      "DEFENSE UPLOAD REQUEST RECEIVED"
    );

    console.log(
      "Content length:",
      req.headers["content-length"]
    );

    console.log(
      "Time:",
      new Date().toISOString()
    );

    next();

  },

  // ==========================================
  // RECEIVE AND SAVE PDF
  // ==========================================
  defenseUpload.single("file"),

  // ==========================================
  // MULTER HAS FINISHED HERE
  // ==========================================
  (req, res) => {

    console.log(
      "MULTER UPLOAD FINISHED"
    );

    console.log(
      "File:",
      req.file?.originalname
    );

    console.log(
      "Size:",
      req.file?.size,
      "bytes"
    );

    console.log(
      "Multer time:",
      Date.now() -
        req.uploadStartedAt,
      "ms"
    );

    if (
      !req.session.user ||
      req.session.user.role !== "Student"
    ) {

      return res.status(403).json({
        success: false,
        message: "Unauthorized."
      });

    }

    if (!req.file) {

      return res.status(400).json({
        success: false,
        message: "No file uploaded."
      });

    }

    const userId = req.session.user.id;

    const sqlGroup = `
            SELECT group_id
            FROM group_members
            WHERE user_id = ?
            LIMIT 1
        `;

    db.query(sqlGroup, [userId], (err, groups) => {
      if (err) {
        console.error("Student defense group error:", err);

        return res.status(500).json({
          success: false,
          message: "Database error.",
        });
      }

      if (!groups.length) {
        // Remove uploaded file because
        // we're rejecting the request.
        fs.unlink(req.file.path, () => {});

        return res.status(404).json({
          success: false,
          message: "No group found.",
        });
      }

      const groupId = groups[0].group_id;

      const title = req.body.title || "Untitled Manuscript";

      const fileName = req.file.filename;

      // ==========================================
      // ONLY FIND CURRENT READY / ONGOING RECORD
      // COMPLETED HISTORY MUST NEVER BE UPDATED
      // ==========================================

      const checkSql = `
                    SELECT
                        defense_record_id,
                        status,
                        final_file_name
                    FROM defense_records
                    WHERE group_id = ?
                      AND status IN (
                          'READY',
                          'ONGOING'
                      )
                    ORDER BY defense_record_id DESC
                    LIMIT 1
                `;

      db.query(checkSql, [groupId], (err, existing) => {
        if (err) {
          fs.unlink(req.file.path, () => {});

          console.error("Defense record check error:", err);

          return res.status(500).json({
            success: false,
            message: "Database error.",
          });
        }

        // ==================================
        // THERE IS A CURRENT RECORD
        // ==================================

        if (existing.length) {
          const current = existing[0];

          // ==============================
          // ONGOING
          // DO NOT ALLOW REPLACEMENT
          // ==============================

          if (current.status === "ONGOING") {
            fs.unlink(req.file.path, () => {});

            return res.status(409).json({
              success: false,
              message:
                "You cannot upload a new manuscript while the defense is ongoing.",
            });
          }

          // ==============================
          // READY
          // REPLACE ONLY CURRENT RECORD
          // ==============================

          const oldFileName = current.final_file_name;

          const updateSql = `
                                UPDATE defense_records
                                SET
                                    title = ?,
                                    final_file_name = ?,
                                    uploaded_by = ?,
                                    uploaded_at = NOW()
                                WHERE defense_record_id = ?
                                  AND status = 'READY'
                            `;

          db.query(
            updateSql,
            [title, fileName, userId, current.defense_record_id],
            (err, result) => {
              if (err) {
                fs.unlink(req.file.path, () => {});

                console.error("Defense manuscript update error:", err);

                return res.status(500).json({
                  success: false,
                  message: "Failed to update manuscript.",
                });
              }

              // Optional:
              // remove previous READY file
              // after successful replacement.
              if (oldFileName && oldFileName !== fileName) {
                const oldPath = path.join(
                  __dirname,
                  "uploads",
                  "defense",
                  oldFileName,
                );

                fs.unlink(oldPath, () => {});
              }

              return res.json({
                success: true,

                defenseRecordId: current.defense_record_id,

                message: "Defense manuscript updated successfully.",
              });
            },
          );

          return;
        }

        // ==================================
        // NO READY / ONGOING RECORD
        //
        // Previous defense is completed
        // OR this is first defense.
        //
        // CREATE NEW DEFENSE RECORD
        // ==================================

        const insertSql = `
                            INSERT INTO defense_records
                            (
                                group_id,
                                title,
                                final_file_name,
                                uploaded_by,
                                status
                            )
                            VALUES
                            (
                                ?,
                                ?,
                                ?,
                                ?,
                                'READY'
                            )
                        `;

        db.query(
          insertSql,
          [groupId, title, fileName, userId],
          (err, result) => {
            if (err) {
              fs.unlink(req.file.path, () => {});

              console.error("Defense manuscript insert error:", err);

              return res.status(500).json({
                success: false,
                message: "Failed to upload defense manuscript.",
              });
            }

            return res.json({
              success: true,

              defenseRecordId: result.insertId,

              message: "New defense manuscript uploaded successfully.",
            });
          },
        );
      });
    });
  },
);

app.get("/student/defense-record", isLoggedIn, (req, res) => {
  const userId = req.session.user.id;

  const sql = `
            SELECT
                g.group_id,
                g.title AS group_title,

                dr.defense_record_id,
                dr.final_file_name,
                dr.uploaded_at,
                dr.status

            FROM group_members gm

            INNER JOIN \`groups\` g
                ON gm.group_id = g.group_id

            LEFT JOIN defense_records dr
                ON dr.group_id = g.group_id
                AND dr.status IN (
                    'READY',
                    'ONGOING'
                )

            WHERE gm.user_id = ?

            ORDER BY
                dr.defense_record_id DESC

            LIMIT 1
        `;

  db.query(sql, [userId], (err, result) => {
    if (err) {
      console.error("Student defense record error:", err);

      return res.status(500).json({
        message: "Failed to load defense record.",
      });
    }

    if (!result.length) {
      return res.status(404).json({
        message: "No group found.",
      });
    }

    return res.json(result[0]);
  });
});

app.get(
  "/student/view-defense/:id",
  isLoggedIn,
  async (req, res) => {
    try {
      if (
        !req.session.user ||
        req.session.user.role !==
          "Student"
      ) {
        return res
          .status(403)
          .send(
            "Unauthorized."
          );
      }

      const defenseRecordId =
        Number(
          req.params.id
        );

      const studentId =
        req.session.user.id;

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        return res
          .status(400)
          .send(
            "Invalid defense record ID."
          );
      }

      const [rows] =
        await db
          .promise()
          .query(
            `
            SELECT
              dr.annotated_file_name,
              dr.final_file_name

            FROM defense_records dr

            INNER JOIN group_members gm
              ON gm.group_id =
                 dr.group_id

            WHERE
              dr.defense_record_id = ?
              AND gm.user_id = ?

            LIMIT 1
            `,
            [
              defenseRecordId,
              studentId
            ]
          );

      if (!rows.length) {
        return res
          .status(404)
          .send(
            "Defense record not found."
          );
      }

      const fileName =
        rows[0]
          .annotated_file_name ||
        rows[0]
          .final_file_name;

      if (!fileName) {
        return res
          .status(404)
          .send(
            "Defense PDF not found."
          );
      }

      const filePath =
        path.join(
          __dirname,
          "uploads",
          "defense",
          fileName
        );

      if (
        !fs.existsSync(
          filePath
        )
      ) {
        return res
          .status(404)
          .send(
            "Defense PDF file not found."
          );
      }

      return res.sendFile(
        filePath
      );

    } catch (error) {
      console.error(
        "STUDENT VIEW DEFENSE ERROR:",
        error
      );

      return res
        .status(500)
        .send(
          "Failed to load defense PDF."
        );
    }
  }
);

app.get(
  "/student/download-defense/:id",
  isLoggedIn,
  async (req, res) => {
    try {
      if (
        !req.session.user ||
        req.session.user.role !==
          "Student"
      ) {
        return res
          .status(403)
          .send(
            "Unauthorized."
          );
      }

      const defenseRecordId =
        Number(
          req.params.id
        );

      const studentId =
        req.session.user.id;

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        return res
          .status(400)
          .send(
            "Invalid defense record ID."
          );
      }

      const [rows] =
        await db
          .promise()
          .query(
            `
            SELECT
              dr.annotated_file_name,
              dr.final_file_name

            FROM defense_records dr

            INNER JOIN group_members gm
              ON gm.group_id =
                 dr.group_id

            WHERE
              dr.defense_record_id = ?
              AND gm.user_id = ?

            LIMIT 1
            `,
            [
              defenseRecordId,
              studentId
            ]
          );

      if (!rows.length) {
        return res
          .status(404)
          .send(
            "Defense record not found."
          );
      }

      const fileName =
        rows[0]
          .annotated_file_name ||
        rows[0]
          .final_file_name;

      if (!fileName) {
        return res
          .status(404)
          .send(
            "Defense PDF not found."
          );
      }

      const filePath =
        path.join(
          __dirname,
          "uploads",
          "defense",
          fileName
        );

      if (
        !fs.existsSync(
          filePath
        )
      ) {
        return res
          .status(404)
          .send(
            "Defense PDF file not found."
          );
      }

      return res.download(
        filePath,
        fileName
      );

    } catch (error) {
      console.error(
        "STUDENT DOWNLOAD DEFENSE ERROR:",
        error
      );

      return res
        .status(500)
        .send(
          "Failed to download defense PDF."
        );
    }
  }
);

app.get(
  "/chairperson/defense-record/:groupId",
  isLoggedIn,

  requireChairpersonGroupAccess,
  async (req, res) => {
    try {
      const groupId = req.authorizedGroupId;

      const [groups] = await db.promise().query(
        `
                    SELECT
                        group_id,
                        title
                    FROM \`groups\`
                    WHERE group_id = ?
                    LIMIT 1
                    `,
        [groupId],
      );

      if (!groups.length) {
        return res.status(404).json({
          message: "Group not found.",
        });
      }

      const [records] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        title,
                        final_file_name,
                        uploaded_by,
                        uploaded_at,
                        status,
                        activity_name,
                        remarks,
                        started_at,
                        completed_at
                    FROM defense_records
                    WHERE group_id = ?
                      AND status IN (
                          'READY',
                          'ONGOING'
                      )
                    ORDER BY defense_record_id DESC
                    LIMIT 1
                    `,
        [groupId],
      );

      if (!records.length) {
        return res.json({
          group_id: groupId,

          group_title: groups[0].title,

          defense_record_id: null,

          final_file_name: null,

          status: null,

          needs_new_manuscript: true,
        });
      }

      return res.json({
        ...records[0],

        group_title: groups[0].title,

        needs_new_manuscript: false,
      });
    } catch (error) {
      console.error("Current defense error:", error);

      return res.status(500).json({
        message: "Failed to load current defense.",
      });
    }
  },
);

app.post(
  "/chairperson/start-defense/:groupId",

  isLoggedIn,

  requireChairpersonGroupAccess,

  async (req, res) => {
    try {
      // ==========================================
      // GROUP ID
      // ==========================================

      const groupId = Number(req.authorizedGroupId);

      // ==========================================
      // AUTHORIZATION
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      if (!Number.isInteger(groupId) || groupId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid group ID.",
        });
      }

      console.log("=================================");

      console.log("START DEFENSE REQUEST");

      console.log("Group ID:", groupId);

      console.log("Chairperson ID:", req.session.user.id);

      console.log("Department:", req.session.user.department);

      console.log("=================================");

      // ==========================================
      // CHECK EXISTING ONGOING DEFENSE
      // ==========================================

      const [ongoingRows] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        final_file_name,
                        status,
                        started_at

                    FROM defense_records

                    WHERE
                        group_id = ?
                        AND status IN (
    'ONGOING',
    'FINALIZING'
)

                    ORDER BY
                        defense_record_id DESC

                    LIMIT 1
                    `,
        [groupId],
      );

      // ==========================================
      // ALREADY STARTED
      // ==========================================

      if (ongoingRows.length > 0) {
        console.log(
          "DEFENSE ALREADY ONGOING:",
          ongoingRows[0].defense_record_id,
        );

        return res.json({
          success: true,

          alreadyStarted: true,

          defenseRecordId: ongoingRows[0].defense_record_id,

          message: "Defense session is already ongoing.",
        });
      }

      // ==========================================
      // FIND LATEST READY MANUSCRIPT
      // ==========================================

      const [readyRows] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        final_file_name,
                        status

                    FROM defense_records

                    WHERE
                        group_id = ?
                        AND status = 'READY'

                    ORDER BY
                        defense_record_id DESC

                    LIMIT 1
                    `,
        [groupId],
      );

      // ==========================================
      // NO READY MANUSCRIPT
      // ==========================================

      if (readyRows.length === 0) {
        console.log("NO READY DEFENSE RECORD:", groupId);

        return res.status(409).json({
          success: false,

          code: "NEW_MANUSCRIPT_REQUIRED",

          message:
            "The student must upload a new manuscript before starting another defense.",
        });
      }

      const defenseRecordId = Number(readyRows[0].defense_record_id);

      console.log("READY DEFENSE FOUND:", defenseRecordId);

      // ==========================================
      // ATOMIC READY -> ONGOING UPDATE
      // ==========================================

      const [updateResult] = await db.promise().query(
        `
                    UPDATE defense_records

                    SET
                        status = 'ONGOING',
                        started_at = NOW()

                    WHERE
                        defense_record_id = ?
                        AND group_id = ?
                        AND status = 'READY'
                    `,
        [defenseRecordId, groupId],
      );

      console.log("START DEFENSE UPDATE RESULT:", {
        affectedRows: updateResult.affectedRows,

        changedRows: updateResult.changedRows,
      });

      // ==========================================
      // UPDATE DID NOT HAPPEN
      //
      // Another request may have started it
      // before this request completed.
      // ==========================================

      if (updateResult.affectedRows === 0) {
        const [recheckRows] = await db.promise().query(
          `
                        SELECT
                            defense_record_id

                        FROM defense_records

                        WHERE
                            group_id = ?
                            AND status = 'ONGOING'

                        ORDER BY
                            defense_record_id DESC

                        LIMIT 1
                        `,
          [groupId],
        );

        if (recheckRows.length > 0) {
          return res.json({
            success: true,

            alreadyStarted: true,

            defenseRecordId: recheckRows[0].defense_record_id,

            message: "Defense session is already ongoing.",
          });
        }

        return res.status(409).json({
          success: false,

          message: "The defense manuscript is no longer ready to start.",
        });
      }

      // ==========================================
      // SUCCESS
      // ==========================================

      console.log("=================================");

      console.log("DEFENSE STARTED SUCCESSFULLY");

      console.log("Group ID:", groupId);

      console.log("Defense Record ID:", defenseRecordId);

      console.log("=================================");

      return res.json({
        success: true,

        alreadyStarted: false,

        defenseRecordId: defenseRecordId,

        message: "Defense session started successfully.",
      });
    } catch (error) {
      // ==========================================
      // DETAILED SERVER LOG
      // ==========================================

      console.error("=================================");

      console.error("START DEFENSE DATABASE ERROR");

      console.error("MESSAGE:", error.message);

      console.error("CODE:", error.code);

      console.error("ERRNO:", error.errno);

      console.error("SQL STATE:", error.sqlState);

      console.error("SQL MESSAGE:", error.sqlMessage);

      console.error("SQL:", error.sql);

      console.error("FULL ERROR:", error);

      console.error("=================================");

      return res.status(500).json({
        success: false,

        message: "Failed to start defense session.",
      });
    }
  },
);

app.get(
  "/chairperson/defense-session/:groupId",
  isLoggedIn,

  requireChairpersonGroupAccess,
  async (req, res) => {
    try {
      const groupId = req.authorizedGroupId;

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dr.defense_record_id,
                        dr.group_id,
                        dr.final_file_name,
                        dr.status,
                        g.title
                    FROM defense_records dr
                    INNER JOIN \`groups\` g
                        ON g.group_id = dr.group_id
                    WHERE dr.group_id = ?
                      AND dr.status IN (
    'ONGOING',
    'FINALIZING'
)
                    ORDER BY dr.defense_record_id DESC
                    LIMIT 1
                    `,
        [groupId],
      );

      if (!rows.length) {
        return res.status(404).json({
          message: "There is no active defense session.",
        });
      }

      return res.json(rows[0]);
    } catch (error) {
      console.error("Defense session error:", error);

      return res.status(500).json({
        message: "Failed to load defense session.",
      });
    }
  },
);
// ============================================================
// FINALIZE DEFENSE AUDIO RECORDING
// ============================================================

async function finalizeDefenseRecording(
  recordingId
) {
  const safeRecordingId =
    Number(recordingId);

  if (
    !Number.isInteger(
      safeRecordingId
    ) ||
    safeRecordingId <= 0
  ) {
    throw new Error(
      "Invalid recording ID."
    );
  }

  // ==========================================================
  // GET RECORDING
  // ==========================================================

  const [recordingRows] =
    await db.promise().query(
      `
      SELECT
          recording_id,
          defense_record_id,
          group_id,
          status

      FROM defense_recordings

      WHERE recording_id = ?

      LIMIT 1
      `,
      [safeRecordingId]
    );

  if (!recordingRows.length) {
    throw new Error(
      "Defense recording not found."
    );
  }

  const recording =
    recordingRows[0];

  // ==========================================================
  // GET ALL STORED CHUNKS IN CORRECT ORDER
  // ==========================================================

  const [chunks] =
    await db.promise().query(
      `
      SELECT
          chunk_id,
          sequence_no,
          file_name,
          file_path,
          status

      FROM defense_recording_chunks

      WHERE recording_id = ?
        AND status = 'STORED'

      ORDER BY sequence_no ASC
      `,
      [safeRecordingId]
    );

  if (!chunks.length) {
    throw new Error(
      "No recording chunks were found."
    );
  }

  // ==========================================================
  // VERIFY CONTINUOUS SEQUENCE
  // ==========================================================

  for (
    let index = 0;
    index < chunks.length;
    index++
  ) {
    const expectedSequence =
      index + 1;

    if (
      Number(
        chunks[index].sequence_no
      ) !== expectedSequence
    ) {
      throw new Error(
        `Missing recording chunk. Expected sequence ${expectedSequence}.`
      );
    }
  }

  // ==========================================================
  // VERIFY FILES EXIST
  // ==========================================================

  const absoluteChunkPaths = [];

  for (const chunk of chunks) {
    const absolutePath =
      path.resolve(
        __dirname,
        chunk.file_path
      );

    if (
      !fs.existsSync(
        absolutePath
      )
    ) {
      throw new Error(
        `Recording file is missing: ${chunk.file_name}`
      );
    }

    absoluteChunkPaths.push(
      absolutePath
    );
  }

  // ==========================================================
  // OUTPUT DIRECTORY
  // ==========================================================

  const finalDirectory =
    path.join(
      __dirname,
      "uploads",
      "defense-recordings"
    );

  await fs.promises.mkdir(
    finalDirectory,
    {
      recursive: true,
    }
  );

  const finalFileName =
    `defense-${recording.defense_record_id}-recording-${safeRecordingId}.webm`;

  const finalFilePath =
    path.join(
      finalDirectory,
      finalFileName
    );

  // ==========================================================
  // TEMPORARY CONCAT FILE
  // ==========================================================

  const concatFilePath =
    path.join(
      finalDirectory,
      `concat-${safeRecordingId}-${crypto.randomUUID()}.txt`
    );

  const concatContent =
    absoluteChunkPaths
      .map(
        filePath => {
          const escaped =
            filePath
              .replace(
                /\\/g,
                "/"
              )
              .replace(
                /'/g,
                "'\\''"
              );

          return `file '${escaped}'`;
        }
      )
      .join("\n");

  await fs.promises.writeFile(
    concatFilePath,
    concatContent,
    "utf8"
  );

  // ==========================================================
  // MARK FINALIZING
  // ==========================================================

  await db.promise().query(
    `
    UPDATE defense_recordings

    SET status = 'FINALIZING'

    WHERE recording_id = ?
    `,
    [safeRecordingId]
  );

  try {
    // ========================================================
    // CONCATENATE ALL WEBM CHUNKS
    // ========================================================

    await execFileAsync(
      "ffmpeg",
      [
        "-y",

        "-f",
        "concat",

        "-safe",
        "0",

        "-i",
        concatFilePath,

        "-c",
        "copy",

        finalFilePath,
      ],
      {
        maxBuffer:
          10 * 1024 * 1024,
      }
    );

    // ========================================================
    // VERIFY OUTPUT
    // ========================================================

    const finalStats =
      await fs.promises.stat(
        finalFilePath
      );

    if (
      !finalStats.size
    ) {
      throw new Error(
        "Final defense recording is empty."
      );
    }

    const relativeFinalPath =
      path
        .relative(
          __dirname,
          finalFilePath
        )
        .replace(
          /\\/g,
          "/"
        );

    // ========================================================
    // MARK RECORDING READY
    // ========================================================

    await db.promise().query(
      `
      UPDATE defense_recordings

      SET
          status = 'READY',
          final_file_name = ?,
          final_file_path = ?,
          ended_at = NOW()

      WHERE recording_id = ?
      `,
      [
        finalFileName,
        relativeFinalPath,
        safeRecordingId,
      ]
    );

    return {
      success: true,

      recordingId:
        safeRecordingId,

      finalFileName,

      finalFilePath:
        relativeFinalPath,

      chunkCount:
        chunks.length,

      fileSize:
        finalStats.size,
    };

  } catch (error) {
    await db.promise().query(
      `
      UPDATE defense_recordings

      SET status = 'FAILED'

      WHERE recording_id = ?
      `,
      [safeRecordingId]
    );

    throw error;

  } finally {
    await fs.promises
      .unlink(
        concatFilePath
      )
      .catch(
        () => {}
      );
  }
}
app.post(
  "/chairperson/defense-recording/finalize",

  isLoggedIn,

  requireChairpersonGroupAccess,

  async (req, res) => {
    try {
      if (
        !req.session.user ||
        req.session.user.role !==
          "Chairperson"
      ) {
        return res.status(403).json({
          success: false,
          message:
            "Chairperson access only.",
        });
      }

      const defenseRecordId =
        Number(
          req.body.defenseRecordId
        );

      const groupId =
        Number(
          req.authorizedGroupId
        );

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Invalid defense record ID.",
        });
      }

      // ======================================================
      // VERIFY DEFENSE
      // ======================================================

      const [defenseRows] =
        await db.promise().query(
          `
          SELECT
              defense_record_id,
              group_id,
              status

          FROM defense_records

          WHERE
              defense_record_id = ?
              AND group_id = ?
              AND status IN (
                  'ONGOING',
                  'FINALIZING'
              )

          LIMIT 1
          `,
          [
            defenseRecordId,
            groupId,
          ]
        );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message:
            "Active defense not found.",
        });
      }

      // ======================================================
      // FIND RECORDING
      // ======================================================

      const [recordingRows] =
        await db.promise().query(
          `
          SELECT
              recording_id,
              status

          FROM defense_recordings

          WHERE defense_record_id = ?

          LIMIT 1
          `,
          [defenseRecordId]
        );

      if (!recordingRows.length) {
        return res.status(404).json({
          success: false,
          message:
            "Defense recording not found.",
        });
      }

      const recording =
        recordingRows[0];

      // Already complete = safe retry.
      if (
        recording.status ===
        "READY"
      ) {
        return res.json({
          success: true,
          alreadyFinalized: true,
          recordingId:
            recording.recording_id,
        });
      }

      const result =
        await finalizeDefenseRecording(
          recording.recording_id
        );

      return res.json(result);

    } catch (error) {
      console.error(
        "FINALIZE DEFENSE RECORDING ERROR:",
        error
      );

      return res.status(500).json({
        success: false,

        message:
          error.message ||
          "Unable to finalize defense recording.",
      });
    }
  }
);
app.post(
  "/chairperson/complete-defense",

  isLoggedIn,

  requireChairpersonGroupAccess,

  async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "Chairperson") {
      return res.status(403).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const { defenseRecordId, groupId, activityName, remarks } = req.body;

    if (!defenseRecordId || !groupId || !activityName || !remarks) {
      return res.status(400).json({
        success: false,
        message: "Activity name and remarks are required.",
      });
    }

    // ==========================================
    // MAKE SURE IT IS THE ACTIVE DEFENSE
    // ==========================================

    const [rows] = await db.promise().query(
      `
                    SELECT
                        defense_record_id,
                        group_id,
                        status
                    FROM defense_records
  WHERE defense_record_id = ?
AND group_id = ?
AND status = 'FINALIZING'
                    LIMIT 1
                    `,
      [defenseRecordId, groupId],
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Defense record not found.",
      });
    }

if (rows[0].status !== "FINALIZING") {
  return res.status(409).json({
    success: false,
    message:
      "The defense is not ready for final completion.",
  });
}

const [unsyncedRows] =
  await db.promise().query(
    `
    SELECT
        dsp.user_id,
        dsp.role,
        dsp.sync_state,
        u.first_name,
        u.last_name

    FROM defense_session_participants dsp

    INNER JOIN users u
        ON u.id = dsp.user_id

    WHERE
        dsp.defense_record_id = ?

        AND dsp.sync_state NOT IN (
            'SYNCED',
            'LEFT'
        )
    `,
    [defenseRecordId],
  );

if (unsyncedRows.length > 0) {
  return res.status(409).json({
    success: false,

    code:
      "PARTICIPANTS_NOT_SYNCED",

    message:
      "Some defense participants are still synchronizing.",

    participants:
      unsyncedRows,
  });
}


const [pendingWriteRows] =
  await db.promise().query(
    `
    SELECT
        COALESCE(
            SUM(pending_writes),
            0
        ) AS total

    FROM defense_session_participants

    WHERE
        defense_record_id = ?
    `,
    [
      defenseRecordId
    ]
  );

const totalPendingWrites =
  Number(
    pendingWriteRows[0]
      ?.total || 0
  );

if (totalPendingWrites > 0) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITES_PENDING",

    message:
      `${totalPendingWrites} defense write(s) are still finishing.`,
  });
}
    // ==========================================
    // COMPLETE DEFENSE
    // ==========================================

  const [completeResult] =
  await db.promise().query(
    `
    UPDATE defense_records

    SET
        activity_name = ?,
        remarks = ?,
        status = 'COMPLETED',
        completed_at = NOW()

    WHERE
        defense_record_id = ?
        AND group_id = ?
        AND status = 'FINALIZING'
    `,
    [
      activityName,
      remarks,
      defenseRecordId,
      groupId,
    ],
  );

if (completeResult.affectedRows === 0) {
  return res.status(409).json({
    success: false,
    message:
      "The defense could not be completed because its status changed.",
  });
}

    return res.json({
      success: true,

      defenseRecordId: Number(defenseRecordId),

      message: "Defense completed successfully.",
    });
  } catch (error) {
    console.error("Complete defense error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to complete defense.",
    });
  }
});

app.get(
  "/chairperson/defense-history/:groupId",
  isLoggedIn,

  requireChairpersonGroupAccess,
  async (req, res) => {
    try {
      const groupId = req.authorizedGroupId;

      if (!groupId) {
        return res.status(400).json({
          message: "Invalid group ID.",
        });
      }

      const [rows] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        activity_name,
                        remarks,
                        started_at,
                        completed_at,
                        final_file_name,
                        annotated_file_name
                    FROM defense_records
                    WHERE group_id = ?
                      AND status = 'COMPLETED'
                    ORDER BY completed_at DESC,
                             defense_record_id DESC
                    `,
        [groupId],
      );

      return res.json({
        success: true,
        defenses: rows,
      });
    } catch (error) {
      console.error("Defense history error:", error);

      return res.status(500).json({
        message: "Failed to load defense history.",
      });
    }
  },
);

app.get(
  "/chairperson/defense-report/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dr.defense_record_id,
                        dr.group_id,

                        g.title AS group_title,

                        dr.title,
                        dr.activity_name,
                        dr.remarks,

                        dr.final_file_name,
                        dr.annotated_file_name,

                        dr.status,
                        dr.uploaded_at,
                        dr.started_at,
                        dr.completed_at

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                        AND dr.status =
                            'COMPLETED'

                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message: "Completed defense report not found.",
        });
      }

      return res.json({
        success: true,
        defense: rows[0],
      });
    } catch (error) {
      console.error("Chairperson defense report error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense report.",
      });
    }
  },
);
// ============================================================
// CHAIRPERSON - EDIT MANUAL DEFENSE COMMENT
// ============================================================
async function resolveManualCommentPdfLocation({
  comment,
  pdfPath,
  chapter,
  pageNumber,
}) {
  const fallback = {
    found: false,
    page_valid: true,

    chapter:
      chapter || null,

    page_number:
      pageNumber || null,

    matched_sentence: null,
    sentence_similarity: null,
    word_overlap: null,
    match_score: null,

    source:
      "unmatched",
  };

  // No PDF available.
  // Save the comment anyway.
  if (!pdfPath) {
    return {
      ...fallback,
      source: "pdf_unavailable",
    };
  }

  const controller =
    new AbortController();

  const timeout =
    setTimeout(
      function () {
        controller.abort();
      },
      7000,
    );

  try {
    const form =
      new FormData();

    form.append(
      "comment",
      comment || "",
    );

    form.append(
      "pdf_path",
      pdfPath || "",
    );

    form.append(
      "chapter",
      chapter || "",
    );

    form.append(
      "page_number",
      pageNumber
        ? String(pageNumber)
        : "",
    );

    const response =
      await fetch(
        "http://127.0.0.1:8000/resolve-comment-location",
        {
          method: "POST",
          body: form,
          signal:
            controller.signal,
        },
      );

    if (!response.ok) {
      const responseText =
        await response.text();

      console.warn(
        "Manual comment location resolver returned an error:",
        response.status,
        responseText,
      );

      return fallback;
    }

    const result =
      await response.json();

    return result;
  } catch (error) {
    if (
      error.name ===
      "AbortError"
    ) {
      console.warn(
        "Manual comment location lookup timed out.",
      );
    } else {
      console.error(
        "Manual comment location lookup failed:",
        error,
      );
    }

    // Important:
    // failure to locate the comment must NOT
    // prevent the comment from being saved.
    return fallback;
  } finally {
    clearTimeout(timeout);
  }
}
// ============================================================
// CHAIRPERSON - EDIT MANUAL DEFENSE COMMENT
// ============================================================

app.put(
  "/chairperson/defense-report-comments/:defenseRecordId/manual/:commentId",
  isLoggedIn,
async (req, res) => {
  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {

      // ==========================================
      // CHAIRPERSON ONLY
      // ==========================================

      if (
        !req.session.user ||
        req.session.user.role !== "Chairperson"
      ) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }


      // ==========================================
      // IDS
      // ==========================================

      const defenseRecordId =
        Number(req.params.defenseRecordId);

      const commentId =
        Number(req.params.commentId);


      if (
        !defenseRecordId ||
        Number.isNaN(defenseRecordId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }


      if (
        !commentId ||
        Number.isNaN(commentId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment ID.",
        });
      }


      // ==========================================
      // COMMENT / CHAPTER / PAGE
      // ==========================================

      const comment =
        String(
          req.body.comment || ""
        ).trim();


      const chapter =
        String(
          req.body.chapter || ""
        ).trim();


      const pageValue =
        String(
          req.body.page_number ?? ""
        ).trim();


      // ==========================================
      // VALIDATE COMMENT
      // ==========================================

      if (!comment) {
        return res.status(400).json({
          success: false,
          message: "Comment cannot be empty.",
        });
      }


      if (comment.length > 2000) {
        return res.status(400).json({
          success: false,
          message: "Comment is too long.",
        });
      }


      // ==========================================
      // VALIDATE CHAPTER
      // Chapter is optional
      // Only Chapter 1 - Chapter 5
      // ==========================================

      let normalizedChapter = null;


      if (chapter) {

        const chapterMatch =
          chapter.match(
            /^Chapter\s+([1-5])$/i
          );


        if (!chapterMatch) {
          return res.status(400).json({
            success: false,
            message:
              "Chapter must be from Chapter 1 to Chapter 5.",
          });
        }


        normalizedChapter =
          `Chapter ${chapterMatch[1]}`;
      }


      // ==========================================
      // VALIDATE PAGE
      // Page is optional
      // ==========================================

      let pageNumber = null;


      if (pageValue) {

        if (
          !/^[1-9]\d*$/.test(pageValue)
        ) {
          return res.status(400).json({
            success: false,
            message:
              "Page number must be a whole number greater than 0.",
          });
        }


        pageNumber =
          Number(pageValue);
      }


      // ==========================================
      // CHECK COMMENT + DEFENSE + DEPARTMENT
      // ==========================================

      const [rows] =
        await db.promise().query(
          `
          SELECT
              dc.comment_id,
              dc.defense_record_id,
              dc.source,

 dr.status,
dr.group_id,
dr.final_file_name,

g.department

          FROM defense_comments dc

          INNER JOIN defense_records dr
              ON dr.defense_record_id =
                 dc.defense_record_id

          INNER JOIN \`groups\` g
              ON g.group_id =
                 dr.group_id

          WHERE
              dc.comment_id = ?
              AND
              dc.defense_record_id = ?
              AND
              dc.source = 'manual'

          LIMIT 1
          `,
          [
            commentId,
            defenseRecordId
          ]
        );


      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message:
            "Manual comment not found.",
        });
      }


      const existingComment =
        rows[0];


      // ==========================================
      // DEPARTMENT ACCESS
      // RD = ALL DEPARTMENTS
      // ==========================================

      if (
        req.session.user.department !== "RD" &&
        req.session.user.department !==
          existingComment.department
      ) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have access to this defense comment.",
        });
      }


      // ==========================================
      // DEFENSE MUST BE ONGOING
      // ==========================================

      if (
        existingComment.status !== "ONGOING"
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Comments can only be edited while the defense is ongoing.",
        });
      }
writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(
    req.session.user.id
  );

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
// ==========================================
// FIND DEFENSE PDF
// ==========================================

let defensePdfPath = "";

if (existingComment.final_file_name) {
  const possiblePdfPath =
    path.join(
      __dirname,
      "uploads",
      "defense",
      existingComment.final_file_name
    );

  if (fs.existsSync(possiblePdfPath)) {
    defensePdfPath = possiblePdfPath;
  }
}


// ==========================================
// RECALCULATE LOCATION AFTER EDIT
// ==========================================

const location =
  await resolveManualCommentPdfLocation({
    comment,
    pdfPath: defensePdfPath,
    chapter:
      normalizedChapter,
    pageNumber:
      pageNumber,
  });


if (location?.page_valid === false) {
  return res.status(400).json({
    success: false,
    message:
      "The entered PDF page does not exist.",
  });
}




const resolvedChapter =
  normalizedChapter ||
  location?.chapter ||
  null;


const resolvedPageNumber =
  pageNumber ||
  location?.page_number ||
  null;


const matchedSentence =
  location?.matched_sentence
    ? String(
        location.matched_sentence
      ).trim()
    : null;
const locationStatus =
  matchedSentence &&
  resolvedPageNumber
    ? "MATCHED"
    : "UNMATCHED";

let sentenceSimilarity = null;

if (
  location?.sentence_similarity !== null &&
  location?.sentence_similarity !== undefined &&
  location?.sentence_similarity !== ""
) {
  const value =
    Number(
      location.sentence_similarity
    );

  if (Number.isFinite(value)) {
    sentenceSimilarity = value;
  }
}


let matchScore = null;

if (
  location?.match_score !== null &&
  location?.match_score !== undefined &&
  location?.match_score !== ""
) {
  const value =
    Number(
      location.match_score
    );

  if (Number.isFinite(value)) {
    matchScore = value;
  }
}
      // ==========================================
      // UPDATE COMMENT + CHAPTER + PAGE
      // ==========================================

      const [result] =
        await db.promise().query(
          `
          UPDATE defense_comments

SET
    comment = ?,
    chapter = ?,
    page_number = ?,

matched_sentence = ?,
sentence_similarity = ?,
match_score = ?,
location_status = ?

          WHERE
              comment_id = ?
              AND
              defense_record_id = ?
              AND
              source = 'manual'
          `,
          [
  comment,

  resolvedChapter,
  resolvedPageNumber,

matchedSentence,
sentenceSimilarity,
matchScore,
locationStatus,

commentId,
defenseRecordId
]
        );


      if (
        result.affectedRows === 0
      ) {
        return res.status(404).json({
          success: false,
          message:
            "Comment was not updated.",
        });
      }


return res.json({
  success: true,

  message:
    "Comment updated successfully.",

  comment:
    comment,

  chapter:
    resolvedChapter,

  page_number:
    resolvedPageNumber,

  matched_sentence:
    matchedSentence,

  sentence_similarity:
    sentenceSimilarity,

  match_score:
    matchScore,
});

} catch (error) {
  console.error(
    "MANUAL COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Failed to process manual comment.",
    });
  }

} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "MANUAL COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
  }
);
// ============================================================
// CHAIRPERSON - DELETE MANUAL DEFENSE COMMENT
// ============================================================

app.delete(
  "/chairperson/defense-report-comments/:defenseRecordId/manual/:commentId",
  isLoggedIn,
async (req, res) => {
  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      // ==========================================
      // CHAIRPERSON ONLY
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      // ==========================================
      // IDS
      // ==========================================

      const defenseRecordId = Number(req.params.defenseRecordId);

      const commentId = Number(req.params.commentId);

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      if (!commentId || Number.isNaN(commentId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment ID.",
        });
      }

      // ==========================================
      // CHECK COMMENT + DEFENSE + DEPARTMENT
      // ==========================================

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dc.comment_id,
                        dc.defense_record_id,
                        dc.source,
                        dr.status,
                        dr.group_id,
                        g.department
                    FROM defense_comments dc

                    INNER JOIN defense_records dr
                        ON dr.defense_record_id =
                           dc.defense_record_id

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    WHERE
                        dc.comment_id = ?
                        AND
                        dc.defense_record_id = ?
                        AND
                        dc.source = 'manual'

                    LIMIT 1
                    `,
        [commentId, defenseRecordId],
      );

      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message: "Manual comment not found.",
        });
      }

      const existingComment = rows[0];

      // ==========================================
      // DEPARTMENT ACCESS
      // ==========================================

      if (
        req.session.user.department !== "RD" &&
        req.session.user.department !== existingComment.department
      ) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this defense comment.",
        });
      }

      // ==========================================
      // DEFENSE MUST BE ONGOING
      // ==========================================

      if (existingComment.status !== "ONGOING") {
        return res.status(400).json({
          success: false,
          message: "Comments can only be deleted while the defense is ongoing.",
        });
      }
writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(
    req.session.user.id
  );

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,
    code:
      "DEFENSE_WRITE_CLOSED",
    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
      // ==========================================
      // DELETE
      // ==========================================

      const [result] = await db.promise().query(
        `
                    DELETE FROM defense_comments

                    WHERE
                        comment_id = ?
                        AND
                        defense_record_id = ?
                        AND
                        source = 'manual'
                    `,
        [commentId, defenseRecordId],
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Comment was not deleted.",
        });
      }

      return res.json({
        success: true,
        message: "Comment deleted successfully.",
      });
} catch (error) {
  console.error(
    "MANUAL COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Failed to process manual comment.",
    });
  }

} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "MANUAL COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
  },
);
app.get(
  "/chairperson/defense-report-comments/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      const [comments] = await db.promise().query(
        `
                    SELECT
dc.comment_id,
dc.comment,
dc.concept,
dc.chapter,
dc.page_number,

dc.matched_sentence,
dc.sentence_similarity,
dc.match_score,

    dc.student_done,
    dc.student_done_by,
    dc.student_done_at,

    dc.verified_done,
    dc.verified_by,
    dc.verified_at,

    dc.source,
    dc.created_at,

u.first_name,
u.last_name,

COALESCE(
    NULLIF(
        (
            SELECT
                GROUP_CONCAT(
                    DISTINCT CONCAT_WS(
                        ' ',
                        contributor.first_name,
                        contributor.last_name
                    )

                    ORDER BY
                        contributor.first_name,
                        contributor.last_name

                    SEPARATOR ', '
                )

            FROM defense_comment_speakers dcs

            INNER JOIN users contributor
                ON contributor.id =
                   dcs.speaker_id

            WHERE
                dcs.comment_id =
                dc.comment_id
        ),
        ''
    ),

    CONCAT_WS(
        ' ',
        u.first_name,
        u.last_name
    )
) AS contributors

FROM defense_comments dc

LEFT JOIN users u
    ON u.id = dc.speaker_id

WHERE dc.defense_record_id = ?

ORDER BY
    dc.created_at ASC,
    dc.comment_id ASC
                    `,
        [defenseRecordId],
      );

      return res.json({
        success: true,
        comments: comments,
      });
    } catch (error) {
      console.error("Chairperson historical comments error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense comments.",
      });
    }
  },
);
app.delete(
  "/chairperson/defense-report-comments/:defenseRecordId/:sourceType/:sourceId",
  isLoggedIn,
async (req, res) => {

  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      // ==========================================
      // CHAIRPERSON ONLY
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const sourceId = Number(req.params.sourceId);

      const sourceType = String(req.params.sourceType || "").toLowerCase();

      if (!defenseRecordId || !sourceId) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment information.",
        });
      }

      if (sourceType !== "nlp" && sourceType !== "annotation") {
        return res.status(400).json({
          success: false,
          message: "Invalid comment type.",
        });
      }

      // ==========================================
      // GET DEFENSE GROUP
      // ==========================================

      const [defenseRows] = await db.promise().query(
        `
SELECT
    dr.defense_record_id,
    dr.group_id,
    dr.status,
    g.department

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense record was not found.",
        });
      }

      const defense = defenseRows[0];

      // ==========================================
      // DEPARTMENT SECURITY
      // ==========================================

      const chairDepartment = req.session.user.department;

      if (chairDepartment !== "RD" && chairDepartment !== defense.department) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to modify this defense.",
        });
      }
if (
  defense.status !==
  "ONGOING"
) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "Comments can only be deleted while the defense is ongoing.",
  });
}

writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(
    req.session.user.id
  );

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
      // ==========================================
      // DELETE NLP / WHISPER COMMENT
      // ==========================================

      if (sourceType === "nlp") {
        const [deleteResult] = await db.promise().query(
          `
DELETE FROM defense_comments

WHERE
    comment_id = ?
    AND group_id = ?
    AND source = 'nlp'
        `,
          [sourceId, defense.group_id],
        );

        if (deleteResult.affectedRows === 0) {
          return res.status(404).json({
            success: false,
            message: "Comment was not found.",
          });
        }
      }

      // ==========================================
      // DELETE PDF ANNOTATION COMMENT
      // ==========================================

      if (sourceType === "annotation") {
        const [deleteResult] = await db.promise().query(
          `
                        DELETE FROM defense_annotations

                        WHERE
                            annotation_id = ?
                            AND defense_record_id = ?
                        `,
          [sourceId, defenseRecordId],
        );

        if (deleteResult.affectedRows === 0) {
          return res.status(404).json({
            success: false,
            message: "Annotation was not found.",
          });
        }
      }

      return res.json({
        success: true,
        message: "Comment deleted successfully.",
      });
} catch (error) {
  console.error(
    "DELETE DEFENSE COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        "Failed to delete comment.",
    });
  }

} finally {

  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {

      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );

    } catch (error) {

      console.error(
        "DEFENSE COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );

    }
  }
}
  },
);
app.put(
  "/chairperson/defense-report-comments/:defenseRecordId/:sourceType/:sourceId",
  isLoggedIn,
async (req, res) => {

  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      // ==========================================
      // CHAIRPERSON ONLY
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const sourceId = Number(req.params.sourceId);

      const sourceType = String(req.params.sourceType || "").toLowerCase();

  const comment =
  String(
    req.body.comment || ""
  ).trim();

const chapter =
  String(
    req.body.chapter || ""
  ).trim();

const pageValue =
  String(
    req.body.page_number ?? ""
  ).trim();


// ==========================================
// VALIDATE CHAPTER
// ==========================================

let normalizedChapter = null;

if (chapter) {

  const match =
    chapter.match(
      /^Chapter\s+([1-5])$/i
    );


  if (!match) {
    return res.status(400).json({
      success: false,
      message:
        "Chapter must be from Chapter 1 to Chapter 5.",
    });
  }


  normalizedChapter =
    `Chapter ${match[1]}`;
}


// ==========================================
// VALIDATE PAGE
// ==========================================

let pageNumber = null;

if (pageValue) {

  if (
    !/^[1-9]\d*$/.test(pageValue)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Page number must be a whole number greater than 0.",
    });
  }


  pageNumber =
    Number(pageValue);
}

      // ==========================================
      // VALIDATION
      // ==========================================

      if (!defenseRecordId || !sourceId) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment information.",
        });
      }

      if (!comment) {
        return res.status(400).json({
          success: false,
          message: "Comment cannot be empty.",
        });
      }

      if (sourceType !== "nlp" && sourceType !== "annotation") {
        return res.status(400).json({
          success: false,
          message: "Invalid comment type.",
        });
      }

      // ==========================================
      // GET DEFENSE RECORD + DEPARTMENT
      // ==========================================

      const [defenseRows] = await db.promise().query(
        `
SELECT
    dr.defense_record_id,
    dr.group_id,
    dr.status,
    g.department

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense record was not found.",
        });
      }

      const defense = defenseRows[0];

      // ==========================================
      // DEPARTMENT SECURITY
      // ==========================================

      const chairDepartment = req.session.user.department;

      if (chairDepartment !== "RD" && chairDepartment !== defense.department) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to modify this defense.",
        });
      }
if (
  defense.status !==
  "ONGOING"
) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

message:
  "Comments can only be edited while the defense is ongoing.",
  });
}

writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(
    req.session.user.id
  );

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
      // ==========================================
      // UPDATE NLP / WHISPER COMMENT
      // ==========================================

      if (sourceType === "nlp") {

  const [updateResult] =
    await db.promise().query(
      `
      UPDATE defense_comments

      SET
          comment = ?,
          chapter = ?,
          page_number = ?

WHERE
    comment_id = ?
    AND group_id = ?
    AND source = 'nlp'
      `,
      [
        comment,
        normalizedChapter,
        pageNumber,
        sourceId,
        defense.group_id
      ]
    );


  if (
    updateResult.affectedRows === 0
  ) {
    return res.status(404).json({
      success: false,
      message:
        "Comment was not found.",
    });
  }
}

      // ==========================================
      // UPDATE PDF ANNOTATION COMMENT
      // ==========================================

      if (sourceType === "annotation") {
        const [updateResult] = await db.promise().query(
          `
                        UPDATE defense_annotations

                        SET
                            comment_text = ?

                        WHERE
                            annotation_id = ?
                            AND defense_record_id = ?
                        `,
          [comment, sourceId, defenseRecordId],
        );

        if (updateResult.affectedRows === 0) {
          return res.status(404).json({
            success: false,
            message: "Annotation comment was not found.",
          });
        }
      }

      return res.json({
        success: true,
        message: "Comment updated successfully.",
      });
 } catch (error) {
  console.error(
    "UPDATE DEFENSE COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        "Failed to update comment.",
    });
  }

} finally {

  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {

      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );

    } catch (error) {

      console.error(
        "DEFENSE COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );

    }
  }
}
  },
);
// ============================================================
// ADD MANUAL / NORMAL DEFENSE COMMENT
// ============================================================

app.post(
  "/chairperson/defense-report-comments/:defenseRecordId/manual",
  isLoggedIn,
 async (req, res) => {
  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      // ==========================================
      // CHECK CHAIRPERSON
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      // ==========================================
      // GET DEFENSE RECORD ID
      // ==========================================

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      // ==========================================
      // GET COMMENT DATA
      // ==========================================

      const comment = String(req.body.comment || "").trim();

      const chapter = String(req.body.chapter || "").trim();

      const pageNumber = String(req.body.page_number ?? "").trim();

      // ==========================================
      // VALIDATE COMMENT
      // ==========================================

      if (!comment) {
        return res.status(400).json({
          success: false,
          message: "Comment is required.",
        });
      }

      // Optional protection
      if (comment.length > 2000) {
        return res.status(400).json({
          success: false,
          message: "Comment is too long.",
        });
      }

      // ==========================================
      // VALIDATE PAGE NUMBER
      // Only when user entered one
      // ==========================================

      if (pageNumber && !/^[1-9]\d*$/.test(pageNumber)) {
        return res.status(400).json({
          success: false,
          message: "Page number must be a whole number greater than 0.",
        });
      }

      // ==========================================
      // GET DEFENSE RECORD
      // Also get department for permission check
      // ==========================================

      const [defenseRows] = await db.promise().query(
        `
 SELECT
    dr.defense_record_id,
    dr.group_id,
    dr.status,
    dr.final_file_name,

    g.department

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      // ==========================================
      // DEFENSE DOES NOT EXIST
      // ==========================================

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense record not found.",
        });
      }

      const defense = defenseRows[0];

      // ==========================================
      // DEPARTMENT ACCESS CHECK
      //
      // RD = can access every department
      // Other Chairperson = own department only
      // ==========================================

      if (
        req.session.user.department !== "RD" &&
        req.session.user.department !== defense.department
      ) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this defense record.",
        });
      }

      // ==========================================
      // ONLY ALLOW WHILE DEFENSE IS ONGOING
      // ==========================================

if (defense.status !== "ONGOING") {
  return res.status(400).json({
    success: false,
    message:
      "Manual comments can only be added while the defense is ongoing.",
  });
}

// ==========================================
// ACQUIRE DEFENSE WRITE SLOT
// ==========================================

writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(
    req.session.user.id
  );

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}

// ==========================================
// FIND DEFENSE PDF
// ==========================================

let defensePdfPath = "";

if (defense.final_file_name) {
  const possiblePdfPath =
    path.join(
      __dirname,
      "uploads",
      "defense",
      defense.final_file_name
    );

  if (fs.existsSync(possiblePdfPath)) {
    defensePdfPath = possiblePdfPath;
  }
}


// ==========================================
// MANUALLY ENTERED PAGE
// ==========================================

const typedPageNumber =
  pageNumber
    ? Number(pageNumber)
    : null;


// ==========================================
// AUTO-DETECT MANUAL COMMENT LOCATION
// ==========================================

const location =
  await resolveManualCommentPdfLocation({
    comment,
    pdfPath: defensePdfPath,
    chapter: chapter || null,
    pageNumber: typedPageNumber,
  });


// ==========================================
// MANUAL PAGE DOES NOT EXIST
// ==========================================

if (location?.page_valid === false) {
  return res.status(400).json({
    success: false,
    message:
      "The entered PDF page does not exist.",
  });
}





// ==========================================
// FINAL LOCATION
// ==========================================

const resolvedChapter =
  chapter ||
  location?.chapter ||
  null;


const resolvedPageNumber =
  typedPageNumber ||
  location?.page_number ||
  null;


const matchedSentence =
  location?.matched_sentence
    ? String(
        location.matched_sentence
      ).trim()
    : null;
const locationStatus =
  matchedSentence &&
  resolvedPageNumber
    ? "MATCHED"
    : "UNMATCHED";

let sentenceSimilarity = null;

if (
  location?.sentence_similarity !== null &&
  location?.sentence_similarity !== undefined &&
  location?.sentence_similarity !== ""
) {
  const value =
    Number(
      location.sentence_similarity
    );

  if (Number.isFinite(value)) {
    sentenceSimilarity = value;
  }
}


let matchScore = null;

if (
  location?.match_score !== null &&
  location?.match_score !== undefined &&
  location?.match_score !== ""
) {
  const value =
    Number(
      location.match_score
    );

  if (Number.isFinite(value)) {
    matchScore = value;
  }
}


// ==========================================
// SAVE MANUAL COMMENT
// ==========================================

const [insertResult] =
  await db.promise().query(
    `
    INSERT INTO defense_comments
    (
        group_id,
        defense_record_id,
        speaker_id,
        transcript_id,
        concept,
        comment,
        source,

        chapter,
        page_number,

matched_sentence,
sentence_similarity,
match_score,
location_status
    )

    VALUES
    (
        ?,
        ?,
        ?,
        NULL,
        NULL,
        ?,
        'manual',

        ?,
        ?,

?,
?,
?,
?
    )
    `,
    [
      defense.group_id,
      defenseRecordId,
      req.session.user.id,

      comment,

      resolvedChapter,
      resolvedPageNumber,

matchedSentence,
sentenceSimilarity,
matchScore,
locationStatus,
    ],
  );

      // ==========================================
      // SUCCESS
      // ==========================================

      return res.json({
        success: true,

        message: "Comment added successfully.",

        comment_id: insertResult.insertId,
      });
} catch (error) {
  console.error(
    "PANELIST UPDATE COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Failed to update comment.",
    });
  }

} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "MANUAL COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
  },
);
// ============================================================
// PANELIST - ADD MANUAL DEFENSE COMMENT
// ============================================================

app.post(
  "/panelist/defense-report-comments/:defenseRecordId/manual",
  isLoggedIn,
async (req, res) => {
  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      // ==========================================
      // PANELIST ONLY
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      // ==========================================
      // IDS
      // ==========================================

      const defenseRecordId = Number(req.params.defenseRecordId);

      const speakerId = Number(req.session.user.id);

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      // ==========================================
      // FORM DATA
      // ==========================================

      const comment = String(req.body.comment || "").trim();

      const chapter = String(req.body.chapter || "").trim();

      const pageNumber = String(req.body.page_number ?? "").trim();

      // ==========================================
      // VALIDATION
      // ==========================================

      if (!comment) {
        return res.status(400).json({
          success: false,
          message: "Comment is required.",
        });
      }

      if (comment.length > 2000) {
        return res.status(400).json({
          success: false,
          message: "Comment is too long.",
        });
      }

      if (pageNumber && !/^[1-9]\d*$/.test(pageNumber)) {
        return res.status(400).json({
          success: false,
          message: "Page number must be a whole number greater than 0.",
        });
      }

      // ==========================================
      // CHECK DEFENSE RECORD
      // ==========================================

      const [defenseRows] = await db.promise().query(
        `
SELECT
    defense_record_id,
    group_id,
    status,
    final_file_name
                    FROM defense_records
                    WHERE defense_record_id = ?
                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense record not found.",
        });
      }

      const defense = defenseRows[0];

      // ==========================================
      // ONLY WHILE DEFENSE IS ONGOING
      // ==========================================

 if (defense.status !== "ONGOING") {
  return res.status(400).json({
    success: false,
    message:
      "Comments can only be added while the defense is ongoing.",
  });
}

// ==========================================
// ACQUIRE DEFENSE WRITE SLOT
// ==========================================

writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(speakerId);

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}

// ==========================================
// FIND DEFENSE PDF
// ==========================================

let defensePdfPath = "";

if (defense.final_file_name) {
  const possiblePdfPath =
    path.join(
      __dirname,
      "uploads",
      "defense",
      defense.final_file_name
    );

  if (fs.existsSync(possiblePdfPath)) {
    defensePdfPath = possiblePdfPath;
  }
}


// ==========================================
// MANUALLY ENTERED PAGE
// ==========================================

const typedPageNumber =
  pageNumber
    ? Number(pageNumber)
    : null;


// ==========================================
// AUTO-DETECT MANUAL COMMENT LOCATION
// ==========================================

const location =
  await resolveManualCommentPdfLocation({
    comment,
    pdfPath: defensePdfPath,
    chapter: chapter || null,
    pageNumber: typedPageNumber,
  });


// ==========================================
// INVALID MANUAL PAGE
// ==========================================

if (location?.page_valid === false) {
  return res.status(400).json({
    success: false,
    message:
      "The entered PDF page does not exist.",
  });
}




// ==========================================
// FINAL LOCATION
// ==========================================

const resolvedChapter =
  chapter ||
  location?.chapter ||
  null;


const resolvedPageNumber =
  typedPageNumber ||
  location?.page_number ||
  null;


const matchedSentence =
  location?.matched_sentence
    ? String(
        location.matched_sentence
      ).trim()
    : null;
const locationStatus =
  matchedSentence &&
  resolvedPageNumber
    ? "MATCHED"
    : "UNMATCHED";

let sentenceSimilarity = null;

if (
  location?.sentence_similarity !== null &&
  location?.sentence_similarity !== undefined &&
  location?.sentence_similarity !== ""
) {
  const value =
    Number(
      location.sentence_similarity
    );

  if (Number.isFinite(value)) {
    sentenceSimilarity = value;
  }
}


let matchScore = null;

if (
  location?.match_score !== null &&
  location?.match_score !== undefined &&
  location?.match_score !== ""
) {
  const value =
    Number(
      location.match_score
    );

  if (Number.isFinite(value)) {
    matchScore = value;
  }
}


// ==========================================
// INSERT MANUAL COMMENT
// ==========================================

const [result] =
  await db.promise().query(
    `
    INSERT INTO defense_comments
    (
        group_id,
        defense_record_id,
        speaker_id,
        transcript_id,
        concept,
        comment,
        source,

        chapter,
        page_number,

matched_sentence,
sentence_similarity,
match_score,
location_status
    )

    VALUES
    (
        ?,
        ?,
        ?,
        NULL,
        NULL,
        ?,
        'manual',

        ?,
        ?,

        ?,
        ?,
        ?,
        ?
    )
    `,
    [
      defense.group_id,
      defenseRecordId,
      speakerId,

      comment,

      resolvedChapter,
      resolvedPageNumber,

matchedSentence,
sentenceSimilarity,
matchScore,
locationStatus,
    ],
  );

      return res.json({
        success: true,
        message: "Comment added successfully.",
        comment_id: result.insertId,
      });
} catch (error) {
  console.error(
    "PANELIST UPDATE COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Failed to update comment.",
    });
  }

} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "MANUAL COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
  },
);
// ============================================================
// PANELIST - EDIT MANUAL DEFENSE COMMENT
// ============================================================

app.put(
  "/panelist/defense-report-comments/:defenseRecordId/manual/:commentId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      // ==========================================
      // PANELIST ONLY
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const commentId = Number(req.params.commentId);

      const speakerId = Number(req.session.user.id);

  const newComment =
  String(
    req.body.comment || ""
  ).trim();

const chapter =
  String(
    req.body.chapter || ""
  ).trim();

const pageValue =
  String(
    req.body.page_number ?? ""
  ).trim();


// ==========================================
// VALIDATE CHAPTER
// ==========================================

let normalizedChapter = null;

if (chapter) {

  const chapterMatch =
    chapter.match(
      /^Chapter\s+([1-5])$/i
    );


  if (!chapterMatch) {
    return res.status(400).json({
      success: false,
      message:
        "Chapter must be from Chapter 1 to Chapter 5.",
    });
  }


  normalizedChapter =
    `Chapter ${chapterMatch[1]}`;
}


// ==========================================
// VALIDATE PAGE
// ==========================================

let pageNumber = null;

if (pageValue) {

  if (
    !/^[1-9]\d*$/.test(pageValue)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Page number must be a whole number greater than 0.",
    });
  }


  pageNumber =
    Number(pageValue);
}

      // ==========================================
      // VALIDATE
      // ==========================================

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      if (!commentId || Number.isNaN(commentId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment ID.",
        });
      }

      if (!newComment) {
        return res.status(400).json({
          success: false,
          message: "Comment cannot be empty.",
        });
      }

      if (newComment.length > 2000) {
        return res.status(400).json({
          success: false,
          message: "Comment is too long.",
        });
      }

      // ==========================================
      // CHECK COMMENT
      // ==========================================

      const [commentRows] = await db.promise().query(
        `
                    SELECT
                        dc.comment_id,
                        dc.defense_record_id,
                        dc.speaker_id,
 dc.source,

dr.status,
dr.final_file_name
                    FROM defense_comments dc

                    INNER JOIN defense_records dr
                        ON dr.defense_record_id =
                           dc.defense_record_id

                    WHERE
                        dc.comment_id = ?
                        AND
                        dc.defense_record_id = ?
                        AND
                        dc.source = 'manual'

                    LIMIT 1
                    `,
        [commentId, defenseRecordId],
      );

      if (!commentRows.length) {
        return res.status(404).json({
          success: false,
          message: "Manual comment not found.",
        });
      }

      const existingComment = commentRows[0];

// ==========================================
// FIND DEFENSE PDF
// ==========================================

let defensePdfPath = "";

if (existingComment.final_file_name) {
  const possiblePdfPath =
    path.join(
      __dirname,
      "uploads",
      "defense",
      existingComment.final_file_name
    );

  if (fs.existsSync(possiblePdfPath)) {
    defensePdfPath = possiblePdfPath;
  }
}


// ==========================================
// RECALCULATE MANUAL COMMENT LOCATION
// ==========================================

const location =
  await resolveManualCommentPdfLocation({
    comment: newComment,
    pdfPath: defensePdfPath,
    chapter:
      normalizedChapter,
    pageNumber:
      pageNumber,
  });


if (location?.page_valid === false) {
  return res.status(400).json({
    success: false,
    message:
      "The entered PDF page does not exist.",
  });
}




const resolvedChapter =
  normalizedChapter ||
  location?.chapter ||
  null;


const resolvedPageNumber =
  pageNumber ||
  location?.page_number ||
  null;


const matchedSentence =
  location?.matched_sentence
    ? String(
        location.matched_sentence
      ).trim()
    : null;
const locationStatus =
  matchedSentence &&
  resolvedPageNumber
    ? "MATCHED"
    : "UNMATCHED";

let sentenceSimilarity = null;

if (
  location?.sentence_similarity !== null &&
  location?.sentence_similarity !== undefined &&
  location?.sentence_similarity !== ""
) {
  const value =
    Number(
      location.sentence_similarity
    );

  if (Number.isFinite(value)) {
    sentenceSimilarity = value;
  }
}


let matchScore = null;

if (
  location?.match_score !== null &&
  location?.match_score !== undefined &&
  location?.match_score !== ""
) {
  const value =
    Number(
      location.match_score
    );

  if (Number.isFinite(value)) {
    matchScore = value;
  }
}
      // ==========================================
      // DEFENSE MUST STILL BE ONGOING
      // ==========================================

      if (existingComment.status !== "ONGOING") {
        return res.status(400).json({
          success: false,
          message: "Comments can only be edited while the defense is ongoing.",
        });
      }
writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(
    req.session.user.id
  );

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
      // ==========================================
      // UPDATE
      // ==========================================

const [result] =
  await db.promise().query(
    `
    UPDATE defense_comments

    SET
        comment = ?,
        chapter = ?,
        page_number = ?,

 matched_sentence = ?,
sentence_similarity = ?,
match_score = ?,
location_status = ?

WHERE
    comment_id = ?
    AND defense_record_id = ?
    AND source = 'manual'
    `,
    [
  newComment,

  resolvedChapter,
  resolvedPageNumber,

  matchedSentence,
  sentenceSimilarity,
  matchScore,
  locationStatus,

  commentId,
  defenseRecordId
]
  );

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Comment could not be updated.",
        });
      }

      return res.json({
        success: true,
        message: "Comment updated successfully.",
      });
} catch (error) {
  console.error(
    "MANUAL COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Failed to process manual comment.",
    });
  }

} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "MANUAL COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
  },
);
// ============================================================
// PANELIST - DELETE MANUAL DEFENSE COMMENT
// ============================================================

app.delete(
  "/panelist/defense-report-comments/:defenseRecordId/manual/:commentId",
  isLoggedIn,
async (req, res) => {
  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      // ==========================================
      // PANELIST ONLY
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const commentId = Number(req.params.commentId);

      const speakerId = Number(req.session.user.id);

      // ==========================================
      // VALIDATE IDS
      // ==========================================

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      if (!commentId || Number.isNaN(commentId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment ID.",
        });
      }

      // ==========================================
      // CHECK COMMENT
      // ==========================================

      const [commentRows] = await db.promise().query(
        `
                    SELECT
                        dc.comment_id,
                        dc.speaker_id,
                        dc.source,
                        dr.status
                    FROM defense_comments dc

                    INNER JOIN defense_records dr
                        ON dr.defense_record_id =
                           dc.defense_record_id

                    WHERE
                        dc.comment_id = ?
                        AND
                        dc.defense_record_id = ?
                        AND
                        dc.source = 'manual'

                    LIMIT 1
                    `,
        [commentId, defenseRecordId],
      );

      if (!commentRows.length) {
        return res.status(404).json({
          success: false,
          message: "Manual comment not found.",
        });
      }

      const existingComment = commentRows[0];

      // ==========================================
      // PANELIST CAN DELETE OWN COMMENT ONLY
      // ==========================================

      if (Number(existingComment.speaker_id) !== speakerId) {
        return res.status(403).json({
          success: false,
          message: "You can only delete your own manual comment.",
        });
      }

      // ==========================================
      // DEFENSE MUST BE ONGOING
      // ==========================================

      if (existingComment.status !== "ONGOING") {
        return res.status(400).json({
          success: false,
          message: "Comments can only be deleted while the defense is ongoing.",
        });
      }
writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(speakerId);

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,
    code:
      "DEFENSE_WRITE_CLOSED",
    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
      // ==========================================
      // DELETE
      // ==========================================

      const [result] = await db.promise().query(
        `
                    DELETE FROM defense_comments
                    WHERE
                        comment_id = ?
                        AND
                        defense_record_id = ?
                        AND
                        source = 'manual'
                        AND
                        speaker_id = ?
                    `,
        [commentId, defenseRecordId, speakerId],
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Comment could not be deleted.",
        });
      }

      return res.json({
        success: true,
        message: "Comment deleted successfully.",
      });
} catch (error) {
  console.error(
    "MANUAL COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Failed to process manual comment.",
    });
  }

} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "MANUAL COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
  },
);

app.put(
  "/panelist/defense-report-comments/:defenseRecordId/nlp/:commentId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {

    let writeSlotAcquired =
      false;

    let writeSlotDefenseRecordId =
      null;

    let writeSlotUserId =
      null;

    try {
      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const commentId = Number(req.params.commentId);

      const panelistId = Number(req.session.user.id);

const comment =
  String(
    req.body.comment || ""
  ).trim();

const chapter =
  String(
    req.body.chapter || ""
  ).trim();

const pageValue =
  String(
    req.body.page_number ?? ""
  ).trim();


// ==========================================
// VALIDATE CHAPTER
// ==========================================

let normalizedChapter = null;

if (chapter) {

  const chapterMatch =
    chapter.match(
      /^Chapter\s+([1-5])$/i
    );


  if (!chapterMatch) {
    return res.status(400).json({
      success: false,
      message:
        "Chapter must be from Chapter 1 to Chapter 5.",
    });
  }


  normalizedChapter =
    `Chapter ${chapterMatch[1]}`;
}


// ==========================================
// VALIDATE PAGE
// ==========================================

let pageNumber = null;

if (pageValue) {

  if (
    !/^[1-9]\d*$/.test(pageValue)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Page number must be a whole number greater than 0.",
    });
  }


  pageNumber =
    Number(pageValue);
}

      if (!defenseRecordId || !commentId) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment information.",
        });
      }

      if (!comment) {
        return res.status(400).json({
          success: false,
          message: "Comment cannot be empty.",
        });
      }

     // ==========================================
// CHECK DEFENSE
// ==========================================

const [defenseRows] =
  await db.promise().query(
    `
    SELECT
        dr.defense_record_id,
        dr.group_id,
        dr.status

    FROM defense_records dr

    WHERE
        dr.defense_record_id = ?

    LIMIT 1
    `,
    [
      defenseRecordId
    ]
  );


if (!defenseRows.length) {

  return res.status(404).json({
    success: false,
    message:
      "Defense record was not found.",
  });
}


const defense =
  defenseRows[0];


// ==========================================
// DEFENSE MUST STILL BE ONGOING
// ==========================================

if (
  defense.status !== "ONGOING"
) {

  return res.status(400).json({
    success: false,
    message:
      "Comments can only be edited while the defense is ongoing.",
  });
}
writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(
    req.session.user.id
  );

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
  // ==========================================
// UPDATE COMMENT
// PANELIST MAY EDIT ANY NLP COMMENT
// IN AN AUTHORIZED DEFENSE
// ==========================================

const [updateResult] =
  await db.promise().query(
    `
    UPDATE defense_comments

    SET
        comment = ?,
        chapter = ?,
        page_number = ?

    WHERE
        comment_id = ?
        AND group_id = ?
        AND defense_record_id = ?
        AND source = 'nlp'
    `,
    [
      comment,
      normalizedChapter,
      pageNumber,
      commentId,
      defense.group_id,
      defenseRecordId
    ]
  );

if (updateResult.affectedRows === 0) {
  return res.status(404).json({
    success: false,
    message: "Comment was not found.",
  });
}

return res.json({
  success: true,
  message: "Comment updated successfully.",
});

      return res.json({
        success: true,
        message: "Comment updated successfully.",
      });
} catch (error) {
  console.error(
    "PANELIST UPDATE COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,

      message:
        error.message ||
        "Failed to update comment.",
    });
  }

} finally {

  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {

      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );

    } catch (error) {

      console.error(
        "NLP COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );

    }
  }
}
  },
);
app.delete(
  "/panelist/defense-report-comments/:defenseRecordId/nlp/:commentId",
  isLoggedIn,
async (req, res) => {

  let writeSlotAcquired =
    false;

  let writeSlotDefenseRecordId =
    null;

  let writeSlotUserId =
    null;

  try {
      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const commentId = Number(req.params.commentId);

      const panelistId = Number(req.session.user.id);

      if (!defenseRecordId || !commentId) {
        return res.status(400).json({
          success: false,
          message: "Invalid comment information.",
        });
      }

const [defenseRows] =
  await db.promise().query(
    `
    SELECT
        defense_record_id,
        group_id,
        status

    FROM defense_records

    WHERE
        defense_record_id = ?

    LIMIT 1
    `,
    [
      defenseRecordId
    ]
  );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense record was not found.",
        });
      }

      const defense = defenseRows[0];
// ==========================================
// DEFENSE MUST STILL BE ONGOING
// ==========================================

if (
  defense.status !==
  "ONGOING"
) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "Comments can only be deleted while the defense is ongoing.",
  });
}

// ==========================================
// ACQUIRE WRITE SLOT
// ==========================================

writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(panelistId);

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,

    code:
      "DEFENSE_WRITE_CLOSED",

    message:
      "The defense is finalizing. Comment changes are no longer allowed.",
  });
}
      // ==========================================
      // DELETE ONLY OWN COMMENT
      // ==========================================

      const [deleteResult] = await db.promise().query(
        `
                    DELETE FROM defense_comments

 WHERE
    comment_id = ?
    AND group_id = ?
    AND speaker_id = ?
    AND source = 'nlp'
                    `,
        [commentId, defense.group_id, panelistId],
      );

      if (deleteResult.affectedRows === 0) {
        return res.status(403).json({
          success: false,
          message: "You can only delete your own comment.",
        });
      }

      return res.json({
        success: true,
        message: "Comment deleted successfully.",
      });
  } catch (error) {
  console.error(
    "PANELIST DELETE COMMENT ERROR:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,

      message:
        error.message ||
        "Failed to delete comment.",
    });
  }

} finally {

  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {

      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );

    } catch (error) {

      console.error(
        "NLP COMMENT WRITE SLOT RELEASE ERROR:",
        error
      );

    }
  }
}
  },
);
app.get(
  "/chairperson/download-defense-report/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Chairperson access only.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!Number.isInteger(defenseRecordId) || defenseRecordId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      const [rows] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        annotated_file_name,
                        final_file_name

                    FROM defense_records

                    WHERE
                        defense_record_id = ?
                        AND status = 'COMPLETED'

                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Completed defense report was not found.",
        });
      }

      const fileName = rows[0].annotated_file_name || rows[0].final_file_name;

      if (!fileName) {
        return res.status(404).json({
          success: false,
          message: "No downloadable defense file is available.",
        });
      }

      const filePath = path.join(__dirname, "uploads", "defense", fileName);

      if (!fs.existsSync(filePath)) {
        console.error("CHAIRPERSON DEFENSE DOWNLOAD FILE NOT FOUND:", filePath);

        return res.status(404).json({
          success: false,
          message: "The defense file does not exist on the server.",
        });
      }

      return res.download(filePath, fileName);
    } catch (error) {
      console.error("CHAIRPERSON DOWNLOAD DEFENSE REPORT ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to download defense report.",
      });
    }
  },
);
// ============================================================
// STUDENT - MARK COMMENT DONE / NOT DONE
// ============================================================

app.put(
  "/student/defense-comments/:defenseRecordId/:commentId/done",
  isLoggedIn,
  async (req, res) => {

    try {

      if (
        !req.session.user ||
        req.session.user.role !== "Student"
      ) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }


      const defenseRecordId =
        Number(req.params.defenseRecordId);

      const commentId =
        Number(req.params.commentId);

      const studentId =
        Number(req.session.user.id);


      if (
        !Number.isInteger(defenseRecordId) ||
        defenseRecordId <= 0 ||
        !Number.isInteger(commentId) ||
        commentId <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense comment.",
        });
      }


      if (
        typeof req.body.student_done !== "boolean"
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid checklist value.",
        });
      }


      const studentDone =
        req.body.student_done === true;


      // ==========================================
      // VERIFY STUDENT BELONGS TO THIS GROUP
      // ==========================================

      const [accessRows] =
        await db.promise().query(
          `
          SELECT
              dc.comment_id,
              dr.defense_record_id,
              dr.group_id,
              dr.status

          FROM defense_comments dc

          INNER JOIN defense_records dr
              ON dr.defense_record_id =
                 dc.defense_record_id

          INNER JOIN group_members gm
              ON gm.group_id =
                 dr.group_id

          WHERE
              dc.comment_id = ?
              AND dc.defense_record_id = ?
              AND gm.user_id = ?

          LIMIT 1
          `,
          [
            commentId,
            defenseRecordId,
            studentId,
          ]
        );


      if (!accessRows.length) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have permission to update this comment.",
        });
      }


      if (
        accessRows[0].status !== "COMPLETED"
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Revision checklist is only available after the defense is completed.",
        });
      }


      // ==========================================
      // UPDATE STUDENT CHECKBOX
      //
      // IMPORTANT:
      // if student unchecks the revision,
      // Chairperson/Panelist verification resets.
      // ==========================================

      if (studentDone) {

        await db.promise().query(
          `
          UPDATE defense_comments

          SET
              student_done = 1,
              student_done_by = ?,
              student_done_at = NOW()

          WHERE
              comment_id = ?
              AND defense_record_id = ?
          `,
          [
            studentId,
            commentId,
            defenseRecordId,
          ]
        );

      } else {

        await db.promise().query(
          `
          UPDATE defense_comments

          SET
              student_done = 0,
              student_done_by = NULL,
              student_done_at = NULL,

              verified_done = 0,
              verified_by = NULL,
              verified_at = NULL

          WHERE
              comment_id = ?
              AND defense_record_id = ?
          `,
          [
            commentId,
            defenseRecordId,
          ]
        );

      }


      return res.json({
        success: true,

        message: studentDone
          ? "Revision marked as done."
          : "Revision returned to pending.",

        student_done: studentDone,

        verified_done: studentDone
          ? undefined
          : false,
      });


    } catch (error) {

      console.error(
        "STUDENT REVISION CHECKLIST ERROR:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to update revision checklist.",
      });

    }

  }
);
// ============================================================
// CHAIRPERSON - VERIFY STUDENT REVISION
// ============================================================

app.put(
  "/chairperson/defense-comments/:defenseRecordId/:commentId/verify",
  isLoggedIn,
  async (req, res) => {

    try {

      if (
        !req.session.user ||
        req.session.user.role !== "Chairperson"
      ) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }


      const defenseRecordId =
        Number(req.params.defenseRecordId);

      const commentId =
        Number(req.params.commentId);

      const chairpersonId =
        Number(req.session.user.id);


      if (
        !Number.isInteger(defenseRecordId) ||
        !Number.isInteger(commentId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense comment.",
        });
      }


      if (
        typeof req.body.verified_done !== "boolean"
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid verification value.",
        });
      }


      const verifiedDone =
        req.body.verified_done === true;


      // ==========================================
      // GET COMMENT + DEFENSE + DEPARTMENT
      // ==========================================

      const [rows] =
        await db.promise().query(
          `
          SELECT
              dc.comment_id,
              dc.student_done,

              dr.defense_record_id,
              dr.group_id,
              dr.status,

              g.department

          FROM defense_comments dc

          INNER JOIN defense_records dr
              ON dr.defense_record_id =
                 dc.defense_record_id

          INNER JOIN \`groups\` g
              ON g.group_id =
                 dr.group_id

          WHERE
              dc.comment_id = ?
              AND dc.defense_record_id = ?

          LIMIT 1
          `,
          [
            commentId,
            defenseRecordId,
          ]
        );


      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense comment not found.",
        });
      }


      const comment =
        rows[0];


      // RD = all departments
      // Department Chairperson = own department

      if (
        req.session.user.department !== "RD" &&
        req.session.user.department !==
          comment.department
      ) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have access to this research group.",
        });
      }


      // ==========================================
      // STUDENT MUST MARK IT DONE FIRST
      // ==========================================

      if (
        verifiedDone &&
        Number(comment.student_done) !== 1
      ) {
        return res.status(400).json({
          success: false,
          message:
            "The student must mark this revision as done before it can be verified.",
        });
      }


      // ==========================================
      // UPDATE VERIFICATION
      // ==========================================

      await db.promise().query(
        `
        UPDATE defense_comments

        SET
            verified_done = ?,

            verified_by =
                CASE
                    WHEN ? = 1
                    THEN ?
                    ELSE NULL
                END,

            verified_at =
                CASE
                    WHEN ? = 1
                    THEN NOW()
                    ELSE NULL
                END

        WHERE
            comment_id = ?
            AND defense_record_id = ?
        `,
        [
          verifiedDone ? 1 : 0,

          verifiedDone ? 1 : 0,
          chairpersonId,

          verifiedDone ? 1 : 0,

          commentId,
          defenseRecordId,
        ]
      );


      return res.json({
        success: true,

        message: verifiedDone
          ? "Revision verified."
          : "Revision verification removed.",

        verified_done:
          verifiedDone,
      });


    } catch (error) {

      console.error(
        "CHAIRPERSON REVISION VERIFY ERROR:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to update verification.",
      });

    }

  }
);
// ============================================================
// PANELIST - VERIFY STUDENT REVISION
// ============================================================

app.put(
  "/panelist/defense-comments/:defenseRecordId/:commentId/verify",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {

    try {

      if (
        !req.session.user ||
        req.session.user.role !== "Panelist"
      ) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }


      const defenseRecordId =
        Number(req.params.defenseRecordId);

      const commentId =
        Number(req.params.commentId);

      const panelistId =
        Number(req.session.user.id);


      if (
        !Number.isInteger(defenseRecordId) ||
        !Number.isInteger(commentId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense comment.",
        });
      }


      if (
        typeof req.body.verified_done !== "boolean"
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid verification value.",
        });
      }


      const verifiedDone =
        req.body.verified_done === true;


      const [rows] =
        await db.promise().query(
          `
          SELECT
              comment_id,
              student_done

          FROM defense_comments

          WHERE
              comment_id = ?
              AND defense_record_id = ?

          LIMIT 1
          `,
          [
            commentId,
            defenseRecordId,
          ]
        );


      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense comment not found.",
        });
      }


      // Student must complete first

      if (
        verifiedDone &&
        Number(rows[0].student_done) !== 1
      ) {
        return res.status(400).json({
          success: false,
          message:
            "The student must mark this revision as done before you can verify it.",
        });
      }


      await db.promise().query(
        `
        UPDATE defense_comments

        SET
            verified_done = ?,

            verified_by =
                CASE
                    WHEN ? = 1
                    THEN ?
                    ELSE NULL
                END,

            verified_at =
                CASE
                    WHEN ? = 1
                    THEN NOW()
                    ELSE NULL
                END

        WHERE
            comment_id = ?
            AND defense_record_id = ?
        `,
        [
          verifiedDone ? 1 : 0,

          verifiedDone ? 1 : 0,
          panelistId,

          verifiedDone ? 1 : 0,

          commentId,
          defenseRecordId,
        ]
      );


      return res.json({
        success: true,

        message: verifiedDone
          ? "Revision verified."
          : "Revision verification removed.",

        verified_done:
          verifiedDone,
      });


    } catch (error) {

      console.error(
        "PANELIST REVISION VERIFY ERROR:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to update verification.",
      });

    }

  }
);
app.get("/student/defense-history", isLoggedIn, async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "Student") {
      return res.status(403).json({
        message: "Unauthorized.",
      });
    }

    const studentId = req.session.user.id;

    // ==========================================
    // GET STUDENT GROUP
    // ==========================================

    const [groups] = await db.promise().query(
      `
                    SELECT
                        g.group_id
                    FROM \`groups\` g
                    INNER JOIN group_members gm
                        ON gm.group_id = g.group_id
                    WHERE gm.user_id = ?
                    LIMIT 1
                    `,
      [studentId],
    );

    if (!groups.length) {
      return res.json({
        success: true,
        defenses: [],
      });
    }

    const groupId = groups[0].group_id;

    // ==========================================
    // GET COMPLETED DEFENSES
    // ==========================================

    const [defenses] = await db.promise().query(
      `
                    SELECT
                        defense_record_id,
                        group_id,
                        activity_name,
                        remarks,
                        completed_at,
                        final_file_name,
                        annotated_file_name
                    FROM defense_records
                    WHERE group_id = ?
                      AND status = 'COMPLETED'
                    ORDER BY
                        completed_at DESC,
                        defense_record_id DESC
                    `,
      [groupId],
    );

    return res.json({
      success: true,
      defenses: defenses,
    });
  } catch (error) {
    console.error("Student defense history error:", error);

    return res.status(500).json({
      message: "Failed to load defense history.",
    });
  }
});

app.get(
  "/chairperson/view-defense/:id",
  isLoggedIn,
  async (
    req,
    res
  ) => {
    try {
      if (
        !req.session.user ||
        req.session.user.role !==
          "Chairperson"
      ) {
        return res
          .status(403)
          .send(
            "Unauthorized."
          );
      }

      const defenseRecordId =
        Number(
          req.params.id
        );

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        return res
          .status(400)
          .send(
            "Invalid defense record ID."
          );
      }

      const [
        rows
      ] =
        await db
          .promise()
          .query(
            `
            SELECT
                annotated_file_name,
                final_file_name,
                status

            FROM defense_records

            WHERE
                defense_record_id = ?

            LIMIT 1
            `,
            [
              defenseRecordId
            ]
          );

      if (
        rows.length === 0
      ) {
        return res
          .status(404)
          .send(
            "Defense record not found."
          );
      }

      // ==========================================
      // COMPLETED DEFENSE:
      // PREFER FINAL ANNOTATED PDF
      // ==========================================

      const fileName =
        rows[0]
          .annotated_file_name ||
        rows[0]
          .final_file_name;

      if (!fileName) {
        return res
          .status(404)
          .send(
            "Defense PDF is unavailable."
          );
      }

      const filePath =
        path.join(
          __dirname,
          "uploads",
          "defense",
          fileName
        );

      if (
        !fs.existsSync(
          filePath
        )
      ) {
        console.error(
          "DEFENSE PDF NOT FOUND:",
          filePath
        );

        return res
          .status(404)
          .send(
            "Defense PDF file was not found."
          );
      }

      return res.sendFile(
        filePath
      );

    } catch (error) {
      console.error(
        "VIEW DEFENSE PDF ERROR:",
        error
      );

      return res
        .status(500)
        .send(
          "Failed to load defense PDF."
        );
    }
  }
);

app.get(
  "/panelist/defense-record/:groupId",
  isLoggedIn,
  requirePanelistGroupAccess,
  async (req, res) => {
    try {
      console.log("========================================");

      console.log("PANELIST DEFENSE RECORD ROUTE REACHED");

      console.log({
        requestedGroupId: req.params.groupId,

        authorizedGroupId: req.authorizedGroupId,

        userId: req.session.user?.id,

        role: req.session.user?.role,

        department: req.session.user?.department,
      });

      console.log("========================================");

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const groupId = req.authorizedGroupId;

      if (!Number.isInteger(groupId) || groupId <= 0) {
        console.log("INVALID AUTHORIZED GROUP ID:", req.authorizedGroupId);

        return res.status(400).json({
          success: false,
          message: "Invalid group ID.",
        });
      }

      const [groups] = await db.promise().query(
        `
                    SELECT
                        group_id,
                        title,
                        adviser_id,
                        department
                    FROM \`groups\`
                    WHERE group_id = ?
                    LIMIT 1
                    `,
        [groupId],
      );

      console.log("PANELIST GROUP RESULT:", groups);

      if (!groups.length) {
        return res.status(404).json({
          success: false,
          message: "Group not found.",
        });
      }

      const [records] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        title,
                        final_file_name,
                        status,
                        uploaded_at,
                        started_at
                    FROM defense_records
                    WHERE group_id = ?
                      AND status IN (
                          'READY',
                          'ONGOING'
                      )
                    ORDER BY
                        defense_record_id DESC
                    LIMIT 1
                    `,
        [groupId],
      );

      console.log("PANELIST CURRENT DEFENSE RECORDS:", records);

      if (!records.length) {
        return res.json({
          success: true,

          group_id: groupId,

          group_title: groups[0].title,

          defense_record_id: null,

          final_file_name: null,

          status: null,

          needs_new_manuscript: true,
        });
      }

      return res.json({
        success: true,

        ...records[0],

        group_title: groups[0].title,

        needs_new_manuscript: false,
      });
    } catch (error) {
      console.error("========================================");

      console.error("PANELIST CURRENT DEFENSE ERROR");

      console.error("MESSAGE:", error.message);

      console.error("CODE:", error.code);

      console.error("SQL MESSAGE:", error.sqlMessage);

      console.error("SQL:", error.sql);

      console.error("FULL ERROR:", error);

      console.error("========================================");

      return res.status(500).json({
        success: false,
        message: "Failed to load current defense.",
      });
    }
  },
);

app.get(
  "/panelist/defense-history/:groupId",
  isLoggedIn,
  requirePanelistGroupAccess,
  async (req, res) => {
    try {
      console.log("========================================");

      console.log("PANELIST DEFENSE HISTORY ROUTE REACHED");

      console.log({
        requestedGroupId: req.params.groupId,

        authorizedGroupId: req.authorizedGroupId,

        userId: req.session.user?.id,

        role: req.session.user?.role,
      });

      console.log("========================================");

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const groupId = req.authorizedGroupId;

      if (!Number.isInteger(groupId) || groupId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid group ID.",
        });
      }

      const [rows] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        activity_name,
                        remarks,
                        completed_at,
                        final_file_name,
                        annotated_file_name
                    FROM defense_records
                    WHERE group_id = ?
                      AND status = 'COMPLETED'
                    ORDER BY
                        completed_at DESC,
                        defense_record_id DESC
                    `,
        [groupId],
      );

      console.log("PANELIST DEFENSE HISTORY RESULT:", rows);

      return res.json({
        success: true,
        defenses: rows,
      });
    } catch (error) {
      console.error("========================================");

      console.error("PANELIST DEFENSE HISTORY ERROR");

      console.error("MESSAGE:", error.message);

      console.error("CODE:", error.code);

      console.error("SQL MESSAGE:", error.sqlMessage);

      console.error("SQL:", error.sql);

      console.error("FULL ERROR:", error);

      console.error("========================================");

      return res.status(500).json({
        success: false,
        message: "Failed to load defense history.",
      });
    }
  },
);

app.get(
  "/panelist/defense-report/:defenseRecordId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dr.defense_record_id,
                        dr.group_id,

                        g.title AS group_title,

                        dr.title,
                        dr.activity_name,
                        dr.remarks,

                        dr.final_file_name,
                        dr.annotated_file_name,

                        dr.status,
                        dr.uploaded_at,
                        dr.started_at,
                        dr.completed_at

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                        AND dr.status =
                            'COMPLETED'

                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message: "Completed defense report not found.",
        });
      }

      return res.json({
        success: true,
        defense: rows[0],
      });
    } catch (error) {
      console.error("Panelist defense report error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense report.",
      });
    }
  },
);

app.get(
  "/panelist/defense-report-comments/:defenseRecordId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      const [comments] = await db.promise().query(
        `
SELECT
dc.comment_id,
dc.comment,
dc.concept,
dc.chapter,
dc.page_number,

dc.matched_sentence,
dc.sentence_similarity,
dc.match_score,

    dc.student_done,
    dc.student_done_by,
    dc.student_done_at,

    dc.verified_done,
    dc.verified_by,
    dc.verified_at,

    dc.source,
    dc.created_at,

u.first_name,
u.last_name,
u.role,

COALESCE(
    NULLIF(
        (
            SELECT
                GROUP_CONCAT(
                    DISTINCT CONCAT_WS(
                        ' ',
                        contributor.first_name,
                        contributor.last_name
                    )

                    ORDER BY
                        contributor.first_name,
                        contributor.last_name

                    SEPARATOR ', '
                )

            FROM defense_comment_speakers dcs

            INNER JOIN users contributor
                ON contributor.id =
                   dcs.speaker_id

            WHERE
                dcs.comment_id =
                dc.comment_id
        ),
        ''
    ),

    CONCAT_WS(
        ' ',
        u.first_name,
        u.last_name
    )
) AS contributors

FROM defense_comments dc

LEFT JOIN users u
    ON u.id = dc.speaker_id

WHERE dc.defense_record_id = ?

ORDER BY
    dc.created_at ASC,
    dc.comment_id ASC
                    `,
        [defenseRecordId],
      );

      return res.json({
        success: true,
        comments,
      });
    } catch (error) {
      console.error("Panelist historical comments error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense comments.",
      });
    }
  },
);

app.get(
  "/panelist/view-defense/:defenseRecordId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
    try {
      const defenseRecordId =
        Number(
          req.params
            .defenseRecordId
        );

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        return res
          .status(400)
          .send(
            "Invalid defense record ID."
          );
      }

      const [rows] =
        await db
          .promise()
          .query(
            `
            SELECT
              annotated_file_name,
              final_file_name
            FROM defense_records
            WHERE defense_record_id = ?
            LIMIT 1
            `,
            [
              defenseRecordId
            ]
          );

      if (!rows.length) {
        return res
          .status(404)
          .send(
            "Defense record not found."
          );
      }

      // ==========================================
      // PREFER FINAL ANNOTATED PDF
      // ==========================================

      const fileName =
        rows[0]
          .annotated_file_name ||
        rows[0]
          .final_file_name;

      if (!fileName) {
        return res
          .status(404)
          .send(
            "Defense PDF not found."
          );
      }

      const filePath =
        path.join(
          __dirname,
          "uploads",
          "defense",
          fileName
        );

      if (
        !fs.existsSync(
          filePath
        )
      ) {
        console.error(
          "PANELIST DEFENSE PDF NOT FOUND:",
          filePath
        );

        return res
          .status(404)
          .send(
            "Defense PDF file not found."
          );
      }

      return res.sendFile(
        filePath
      );

    } catch (error) {
      console.error(
        "PANELIST VIEW DEFENSE ERROR:",
        error
      );

      return res
        .status(500)
        .send(
          "Failed to load defense PDF."
        );
    }
  },
);

app.get(
  "/panelist/download-defense/:defenseRecordId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
    try {
      const defenseRecordId =
        Number(
          req.params
            .defenseRecordId
        );

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        return res
          .status(400)
          .send(
            "Invalid defense record ID."
          );
      }

      const [rows] =
        await db
          .promise()
          .query(
            `
            SELECT
              annotated_file_name,
              final_file_name
            FROM defense_records
            WHERE defense_record_id = ?
            LIMIT 1
            `,
            [
              defenseRecordId
            ]
          );

      if (!rows.length) {
        return res
          .status(404)
          .send(
            "Defense record not found."
          );
      }

      const fileName =
        rows[0]
          .annotated_file_name ||
        rows[0]
          .final_file_name;

      if (!fileName) {
        return res
          .status(404)
          .send(
            "Defense PDF not found."
          );
      }

      const filePath =
        path.join(
          __dirname,
          "uploads",
          "defense",
          fileName
        );

      if (
        !fs.existsSync(
          filePath
        )
      ) {
        return res
          .status(404)
          .send(
            "Defense PDF file not found."
          );
      }

      return res.download(
        filePath,
        fileName
      );

    } catch (error) {
      console.error(
        "PANELIST DOWNLOAD DEFENSE ERROR:",
        error
      );

      return res
        .status(500)
        .send(
          "Failed to download defense PDF."
        );
    }
  },
);

app.get(
  "/panelist/view-defense-report/:defenseRecordId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).send("Unauthorized.");
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId) {
        return res.status(400).send("Invalid defense record ID.");
      }

      const [rows] = await db.promise().query(
        `
                    SELECT
                        annotated_file_name,
                        final_file_name
                    FROM defense_records
                    WHERE defense_record_id = ?
                      AND status = 'COMPLETED'
                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!rows.length) {
        return res.status(404).send("Defense report not found.");
      }

      /*
       * Prefer annotated report.
       * If there is no annotated file yet,
       * use the original defense manuscript.
       */
      const fileName = rows[0].annotated_file_name || rows[0].final_file_name;

      if (!fileName) {
        return res.status(404).send("Defense report file is unavailable.");
      }

      const filePath = path.join(__dirname, "uploads", "defense", fileName);

      if (!fs.existsSync(filePath)) {
        console.error("PANELIST DEFENSE REPORT FILE NOT FOUND:", filePath);

        return res
          .status(404)
          .send("Defense report file does not exist on the server.");
      }

      return res.sendFile(filePath);
    } catch (error) {
      console.error("Panelist view defense report error:", error);

      return res.status(500).send("Failed to load defense report.");
    }
  },
);

app.get(
  "/panelist/download-defense-report/:defenseRecordId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).send("Unauthorized.");
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId) {
        return res.status(400).send("Invalid defense record ID.");
      }

      const [rows] = await db.promise().query(
        `
                    SELECT
                        annotated_file_name,
                        final_file_name
                    FROM defense_records
                    WHERE defense_record_id = ?
                      AND status = 'COMPLETED'
                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!rows.length) {
        return res.status(404).send("Defense report not found.");
      }

      const fileName = rows[0].annotated_file_name || rows[0].final_file_name;

      if (!fileName) {
        return res.status(404).send("Defense report file is unavailable.");
      }

      const filePath = path.join(__dirname, "uploads", "defense", fileName);

      if (!fs.existsSync(filePath)) {
        return res.status(404).send("Defense report file does not exist.");
      }

      return res.download(filePath, fileName);
    } catch (error) {
      console.error("Panelist download defense report error:", error);

      return res.status(500).send("Failed to download defense report.");
    }
  },
);
app.get(
  "/student/download-defense-report/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Student") {
        return res.status(403).json({
          success: false,
          message: "Student access only.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!Number.isInteger(defenseRecordId) || defenseRecordId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      const studentId = req.session.user.id;

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dr.defense_record_id,
                        dr.group_id,
                        dr.annotated_file_name,
                        dr.final_file_name

                    FROM defense_records dr

                    INNER JOIN group_members gm
                        ON gm.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?
                        AND dr.status =
                            'COMPLETED'
                        AND gm.user_id = ?

                    LIMIT 1
                    `,
        [defenseRecordId, studentId],
      );

      if (rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Defense report was not found or you do not have access.",
        });
      }

      const fileName = rows[0].annotated_file_name || rows[0].final_file_name;

      if (!fileName) {
        return res.status(404).json({
          success: false,
          message: "No downloadable defense file is available.",
        });
      }

      const filePath = path.join(__dirname, "uploads", "defense", fileName);

      if (!fs.existsSync(filePath)) {
        console.error("STUDENT DEFENSE DOWNLOAD FILE NOT FOUND:", filePath);

        return res.status(404).json({
          success: false,
          message: "The defense file does not exist on the server.",
        });
      }

      return res.download(filePath, fileName);
    } catch (error) {
      console.error("STUDENT DOWNLOAD DEFENSE REPORT ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to download defense report.",
      });
    }
  },
);
//defense session

app.get(
  "/panelist/defense-session/:groupId",
  isLoggedIn,
  requirePanelistGroupAccess,
  async (req, res) => {
    try {
      const groupId = Number(req.params.groupId);

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dr.defense_record_id,
                        dr.title,
                        dr.final_file_name,
                        dr.status,

                        g.group_id,
                        g.title AS group_title

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

  WHERE dr.group_id = ?
  AND dr.status IN (
      'ONGOING',
      'FINALIZING'
  )

                    ORDER BY
                        dr.defense_record_id DESC

                    LIMIT 1
                    `,
        [groupId],
      );

      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message: "There is no active defense session.",
        });
      }

      return res.json(rows[0]);
    } catch (error) {
      console.error("Panelist defense session error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense session.",
      });
    }
  },
);

app.post(
  "/defense/save-annotated-pdf",

  isLoggedIn,

  // IMPORTANT:
  // Multer must run before the access
  // middleware because defense_record_id
  // is inside multipart/form-data.
  annotatedPdfUpload.single(
    "pdf"
  ),

  requireDefenseSessionParticipantAccess,

  async (
    req,
    res
  ) => {
    try {
      if (
        req.session.user.role !==
        "Chairperson"
      ) {
        return res
          .status(403)
          .json({
            success: false,
            message:
              "Only a Chairperson can generate the final annotated PDF.",
          });
      }

      if (
        req.authorizedDefenseStatus !==
        "FINALIZING"
      ) {
        return res
          .status(409)
          .json({
            success: false,
            message:
              "The annotated PDF can only be finalized while the defense is finalizing.",
          });
      }

      const defenseRecordId =
        Number(
          req.body
            .defense_record_id
        );

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        return res
          .status(400)
          .json({
            success: false,
            message:
              "Invalid defense record ID.",
          });
      }

      if (
        !req.file ||
        !req.file.buffer ||
        req.file.buffer.length ===
          0
      ) {
        return res
          .status(400)
          .json({
            success: false,
            message:
              "Annotated PDF file is required.",
          });
      }

      const [
        defenseRows
      ] =
        await db
          .promise()
          .query(
            `
            SELECT
                defense_record_id

            FROM defense_records

            WHERE
                defense_record_id = ?

            LIMIT 1
            `,
            [
              defenseRecordId
            ]
          );

      if (
        !defenseRows.length
      ) {
        return res
          .status(404)
          .json({
            success: false,
            message:
              "Defense record not found.",
          });
      }

      const filename =
        `defense${defenseRecordId}manuascript.pdf`;

      const defenseDirectory =
        path.join(
          __dirname,
          "uploads",
          "defense"
        );

      await fs.promises.mkdir(
        defenseDirectory,
        {
          recursive: true,
        }
      );

      const filepath =
        path.join(
          defenseDirectory,
          filename
        );

      await fs.promises.writeFile(
        filepath,
        req.file.buffer
      );

      await db
        .promise()
        .query(
          `
          UPDATE defense_records

          SET
              annotated_file_name = ?

          WHERE
              defense_record_id = ?
          `,
          [
            filename,
            defenseRecordId,
          ]
        );

      return res.json({
        success: true,
        filename,
      });

    } catch (error) {
      console.error(
        "SAVE ANNOTATED PDF ERROR:",
        error
      );

      return res
        .status(500)
        .json({
          success: false,
          message:
            error.message ||
            "Failed to save annotated PDF.",
        });
    }
  }
);

app.get("/chairperson/download-defense/:id", isLoggedIn, (req, res) => {
  db.query(
    `
SELECT annotated_file_name
FROM defense_records
WHERE defense_record_id=?
`,

    [req.params.id],

    (err, result) => {
      if (err) return res.status(500).send(err);

      if (!result[0].annotated_file_name) {
        return res.send("No annotated PDF available");
      }

      const filePath = path.join(
        __dirname,
        "uploads",
        "defense",
        result[0].annotated_file_name,
      );

      res.download(filePath);
    },
  );
});
async function acquireDefenseWriteSlot(
  defenseRecordId,
  userId
) {
  const [result] =
    await db.promise().query(
      `
      UPDATE
          defense_session_participants dsp

      INNER JOIN defense_records dr
          ON dr.defense_record_id =
             dsp.defense_record_id

      SET
          dsp.pending_writes =
              dsp.pending_writes + 1,

          dsp.last_seen_at =
              CURRENT_TIMESTAMP(3)

      WHERE
          dsp.defense_record_id = ?
          AND dsp.user_id = ?

          AND (
              (
                  dr.status = 'ONGOING'
                  AND dsp.sync_state = 'ACTIVE'
              )

              OR

              (
                  dr.status = 'FINALIZING'
                  AND dsp.sync_state = 'FLUSHING'
              )
          )
      `,
      [
        Number(defenseRecordId),
        Number(userId),
      ]
    );

  return (
    result.affectedRows === 1
  );
}


async function releaseDefenseWriteSlot(
  defenseRecordId,
  userId
) {
  await db.promise().query(
    `
    UPDATE defense_session_participants

    SET
        pending_writes =
            GREATEST(
                pending_writes - 1,
                0
            ),

        last_seen_at =
            CURRENT_TIMESTAMP(3)

    WHERE
        defense_record_id = ?
        AND user_id = ?
    `,
    [
      Number(defenseRecordId),
      Number(userId),
    ]
  );
}
async function getDefenseWritePermission(
  defenseRecordId,
  userId
) {
  const safeDefenseRecordId =
    Number(defenseRecordId);

  const safeUserId =
    Number(userId);

  if (
    !Number.isInteger(
      safeDefenseRecordId
    ) ||
    safeDefenseRecordId <= 0 ||
    !Number.isInteger(
      safeUserId
    ) ||
    safeUserId <= 0
  ) {
    return {
      allowed: false,
      statusCode: 400,
      code: "INVALID_DEFENSE_WRITE",
      message:
        "Invalid defense write request.",
    };
  }

  const [rows] =
    await db.promise().query(
      `
      SELECT
          dr.defense_record_id,
          dr.group_id,
          dr.status,
          dr.final_file_name,

          dsp.sync_state

      FROM defense_records dr

      LEFT JOIN
          defense_session_participants dsp
          ON dsp.defense_record_id =
             dr.defense_record_id
          AND dsp.user_id = ?

      WHERE
          dr.defense_record_id = ?

      LIMIT 1
      `,
      [
        safeUserId,
        safeDefenseRecordId,
      ]
    );

  if (!rows.length) {
    return {
      allowed: false,
      statusCode: 404,
      code: "DEFENSE_NOT_FOUND",
      message:
        "Defense record not found.",
    };
  }

  const defense =
    rows[0];

  const defenseStatus =
    String(
      defense.status || ""
    ).toUpperCase();

  const syncState =
    defense.sync_state
      ? String(
          defense.sync_state
        ).toUpperCase()
      : null;

  // ==========================================
  // NORMAL ACTIVE DEFENSE
  // ==========================================

  if (
    defenseStatus ===
    "ONGOING"
  ) {
    if (
      syncState !==
      "ACTIVE"
    ) {
      return {
        allowed: false,
        statusCode: 409,
        code:
          "PARTICIPANT_NOT_ACTIVE",
        message:
          "This device is not an active defense participant.",
      };
    }

    return {
      allowed: true,
      defense,
    };
  }

  // ==========================================
  // FINALIZATION
  // ONLY PENDING WORK MAY FINISH
  // ==========================================

  if (
    defenseStatus ===
    "FINALIZING"
  ) {
    if (
      syncState !==
      "FLUSHING"
    ) {
      return {
        allowed: false,
        statusCode: 409,
        code:
          "DEVICE_ALREADY_SYNCED",
        message:
          "This device has already finished synchronization.",
      };
    }

    return {
      allowed: true,
      defense,
    };
  }

  return {
    allowed: false,
    statusCode: 409,
    code:
      "DEFENSE_WRITE_CLOSED",
    message:
      "This defense no longer accepts changes.",
  };
}


function rejectDefenseWrite(
  res,
  permission
) {
  return res
    .status(
      permission.statusCode ||
      409
    )
    .json({
      success: false,
      code:
        permission.code ||
        "DEFENSE_WRITE_REJECTED",
      message:
        permission.message ||
        "Defense changes are no longer allowed.",
    });
}
// ============================================================
// CREATE PDF.JS DEFENSE ANNOTATION
// ============================================================

app.post("/defense/annotations", async (req, res) => {
  let writeSlotAcquired = false;
let writeSlotDefenseRecordId = null;
let writeSlotUserId = null;
  try {
    if (!req.session.user) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    const userId = req.session.user.id;

    const {
      defense_record_id,
      annotation_id,
      annotation_type,
      page_number,
      x,
      y,
      width,
      height,
      selected_text,
      comment_text,
      color,
      pdfjs_uid,
      pdfjs_data,
    } = req.body;

    // =====================================================
    // VALIDATION
    // =====================================================

    if (!defense_record_id || !page_number) {
      return res.status(400).json({
        success: false,
        message: "Missing defense_record_id or page_number",
      });
    }

    const type = annotation_type || "highlight";

    if (!["highlight", "comment"].includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid annotation type",
      });
    }

  // =====================================================
// CHECK DEFENSE WRITE STATE
// =====================================================

const writePermission =
  await getDefenseWritePermission(
    defense_record_id,
    userId
  );

if (!writePermission.allowed) {
  return rejectDefenseWrite(
    res,
    writePermission
  );
}
writeSlotDefenseRecordId =
  Number(defense_record_id);

writeSlotUserId =
  Number(userId);

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,
    code:
      "DEFENSE_WRITE_CLOSED",
    message:
      "The defense is no longer accepting annotation changes.",
  });
}
    // =====================================================
    // FIRST: CHECK DATABASE ANNOTATION ID
    // =====================================================

    if (annotation_id) {
      const [existingById] = await db.promise().query(
        `
    SELECT
        annotation_id,
        user_id
    FROM defense_annotations
    WHERE annotation_id = ?
      AND defense_record_id = ?
    LIMIT 1
    `,
        [annotation_id, defense_record_id],
      );

      if (existingById.length > 0) {
        const existingAnnotationId = existingById[0].annotation_id;

        const existingOwnerId = existingById[0].user_id;

        // Do not allow one panelist/device
        // to overwrite another user's annotation.
        if (Number(existingOwnerId) !== Number(userId)) {
          return res.json({
            success: true,
            action: "readonly",
            annotation_id: existingAnnotationId,
          });
        }

        await db.promise().query(
          `
  UPDATE defense_annotations
  SET
      annotation_type = ?,
      page_number = ?,

      x = ?,
      y = ?,
      width = ?,
      height = ?,

      selected_text = ?,
      comment_text = ?,

      color = ?,

      pdfjs_data = ?

  WHERE annotation_id = ?
    AND user_id = ?
  `,
          [
            type,
            page_number,

            x ?? null,
            y ?? null,
            width ?? null,
            height ?? null,

            selected_text ?? null,
            comment_text ?? null,

            color || "#FFFF00",

            pdfjs_data ? JSON.stringify(pdfjs_data) : null,

            existingAnnotationId,
            userId,
          ],
        );

        return res.json({
          success: true,
          action: "updated",
          annotation_id: existingAnnotationId,
        });
      }
    }
    // =====================================================
    // CHECK IF PDF.JS ANNOTATION ALREADY EXISTS
    // =====================================================

    if (pdfjs_uid) {
      const [existingRows] = await db.promise().query(
        `
               SELECT
    annotation_id,
    user_id
FROM defense_annotations
WHERE defense_record_id = ?
AND pdfjs_uid = ?
LIMIT 1
                `,
        [defense_record_id, pdfjs_uid],
      );

      // =================================================
      // UPDATE EXISTING ANNOTATION
      // =================================================

      if (existingRows.length > 0) {
        const annotationId = existingRows[0].annotation_id;

        const existingOwnerId = existingRows[0].user_id;

        // =================================================
        // ANNOTATION BELONGS TO ANOTHER USER
        // =================================================

        if (Number(existingOwnerId) !== Number(userId)) {
          return res.json({
            success: true,
            action: "readonly",
            annotation_id: annotationId,
          });
        }

        await db.promise().query(
          `
  UPDATE defense_annotations

  SET
      annotation_type = ?,
      page_number = ?,

      x = ?,
      y = ?,
      width = ?,
      height = ?,

      selected_text = ?,
      comment_text = ?,

      color = ?,

      pdfjs_data = ?

  WHERE annotation_id = ?
    AND user_id = ?
  `,
          [
            type,
            page_number,

            x ?? null,
            y ?? null,
            width ?? null,
            height ?? null,

            selected_text ?? null,
            comment_text ?? null,

            color || "#FFFF00",

            pdfjs_data ? JSON.stringify(pdfjs_data) : null,

            annotationId,
            userId,
          ],
        );

        return res.json({
          success: true,

          action: "updated",

          annotation_id: annotationId,
        });
      }
    }
// =====================================================
// OLD DATABASE ANNOTATION ID WAS PROVIDED,
// BUT THE ROW NO LONGER EXISTS.
//
// This means this is most likely a stale save arriving
// after the annotation was deleted.
//
// DO NOT recreate it as a new annotation.
// =====================================================

if (annotation_id) {
  return res.json({
    success: true,
    action: "ignored_deleted",
    annotation_id: null,
  });
}
    // =====================================================
    // INSERT NEW ANNOTATION
    // =====================================================

    const [result] = await db.promise().query(
      `
            INSERT INTO defense_annotations
            (
                defense_record_id,

                user_id,

                annotation_type,

                page_number,

                x,
                y,
                width,
                height,

                selected_text,
                comment_text,

                color,

                pdfjs_uid,

                pdfjs_data
            )

            VALUES
            (
                ?,
                ?,
                ?,
                ?,

                ?,
                ?,
                ?,
                ?,

                ?,
                ?,

                ?,

                ?,

                ?
            )
            `,
      [
        defense_record_id,

        userId,

        type,

        page_number,

        x ?? null,
        y ?? null,
        width ?? null,
        height ?? null,

        selected_text ?? null,
        comment_text ?? null,

        color || "#FFFF00",

        pdfjs_uid || null,

        pdfjs_data ? JSON.stringify(pdfjs_data) : null,
      ],
    );

    // =====================================================
    // RESPONSE
    // =====================================================

    res.json({
      success: true,

      action: "created",

      annotation_id: result.insertId,
    });
 } catch (error) {
  console.error(
    "Save annotation error:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        "Failed to save annotation",
    });
  }
} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "ANNOTATION WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
});

// ============================================================
// GET ALL ANNOTATIONS FOR A DEFENSE RECORD
// ============================================================

app.get(
  "/defense/annotations/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      const { defenseRecordId } = req.params;

      const [rows] = await db.promise().query(
        `
                    SELECT
                        da.annotation_id,
                        da.defense_record_id,
                        da.user_id,
                        da.pdfjs_uid,
                        da.annotation_type,
                        da.page_number,
                        da.x,
                        da.y,
                        da.width,
                        da.height,
                        da.selected_text,
                        da.comment_text,
                        da.color,
                        da.pdfjs_data,
                        da.created_at,
                        da.updated_at,

                        u.first_name,
                        u.middle_initial,
                        u.last_name,
                        u.profile_pic,
                        u.role,
                        u.department

                    FROM defense_annotations da

                    LEFT JOIN users u
                        ON da.user_id = u.id

                    WHERE da.defense_record_id = ?

                    ORDER BY
                        da.page_number ASC,
                        da.created_at ASC
                    `,
        [defenseRecordId],
      );

      const annotations = rows.map((row) => {
        let pdfjsData = null;

        if (row.pdfjs_data) {
          try {
            pdfjsData =
              typeof row.pdfjs_data === "string"
                ? JSON.parse(row.pdfjs_data)
                : row.pdfjs_data;
          } catch (error) {
            console.error("Invalid pdfjs_data:", error);
          }
        }

        let middleInitial = "";

        if (row.middle_initial) {
          const cleanMiddle = String(row.middle_initial)
            .replace(/\./g, "")
            .trim();

          if (cleanMiddle) {
            middleInitial = `${cleanMiddle}.`;
          }
        }

        const fullName = [row.first_name, middleInitial, row.last_name]
          .filter(Boolean)
          .join(" ")
          .trim();

        return {
          annotation_id: row.annotation_id,

          defense_record_id: row.defense_record_id,

          user_id: row.user_id,

          pdfjs_uid: row.pdfjs_uid,

          annotation_type: row.annotation_type,

          page_number: row.page_number,

          x: row.x,

          y: row.y,

          width: row.width,

          height: row.height,

          selected_text: row.selected_text,

          comment_text: row.comment_text,

          color: row.color,

          pdfjs_data: pdfjsData,

          created_at: row.created_at,

          updated_at: row.updated_at,

          // ====================================
          // THESYNC ANNOTATION AUTHOR
          // ====================================

          author: {
            user_id: row.user_id,

            name: fullName || "Unknown User",

            first_name: row.first_name,

            middle_initial: row.middle_initial,

            last_name: row.last_name,

            role: row.role,

            department: row.department,

            profile_pic: row.profile_pic
              ? `/uploads/${row.profile_pic}`
              : "/user-avatar.png",
          },
        };
      });

      res.json({
        success: true,

        annotations,
      });
    } catch (error) {
      console.error("Get annotations error:", error);

      res.status(500).json({
        success: false,

        message: "Failed to load annotations",
      });
    }
  },
);

// ============================================================
// UPDATE COMMENT / ANNOTATION
// ============================================================

app.put("/defense/annotations/:annotationId", async (req, res) => {
  let writeSlotAcquired = false;
let writeSlotDefenseRecordId = null;
let writeSlotUserId = null;
  try {
    if (!req.session.user) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    const userId = req.session.user.id;

    const { annotationId } = req.params;
const [annotationRows] =
  await db.promise().query(
    `
    SELECT
        defense_record_id
    FROM defense_annotations
    WHERE
        annotation_id = ?
        AND user_id = ?
    LIMIT 1
    `,
    [
      annotationId,
      userId,
    ]
  );

if (!annotationRows.length) {
  return res.status(404).json({
    success: false,
    message:
      "Annotation not found or you do not have permission.",
  });
}

const writePermission =
  await getDefenseWritePermission(
    annotationRows[0]
      .defense_record_id,
    userId
  );

if (!writePermission.allowed) {
  return rejectDefenseWrite(
    res,
    writePermission
  );
}
writeSlotDefenseRecordId =
  Number(
    annotationRows[0]
      .defense_record_id
  );

writeSlotUserId =
  Number(userId);

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,
    code:
      "DEFENSE_WRITE_CLOSED",
    message:
      "The defense is no longer accepting annotation changes.",
  });
}
    const {
      annotation_type,
      page_number,
      x,
      y,
      width,
      height,
      selected_text,
      comment_text,
      color,
      pdfjs_data,
    } = req.body;

    const [result] = await db.promise().query(
      `
            UPDATE defense_annotations
            SET
                annotation_type = COALESCE(?, annotation_type),
                page_number = COALESCE(?, page_number),
x = COALESCE(?, x),
y = COALESCE(?, y),
width = COALESCE(?, width),
height = COALESCE(?, height),
selected_text = COALESCE(?, selected_text),
comment_text = COALESCE(?, comment_text),
                color = COALESCE(?, color),
                pdfjs_data = COALESCE(?, pdfjs_data)
            WHERE annotation_id = ?
              AND user_id = ?
            `,
      [
        annotation_type ?? null,
        page_number ?? null,
        x ?? null,
        y ?? null,
        width ?? null,
        height ?? null,
        selected_text ?? null,
        comment_text ?? null,
        color ?? null,
        pdfjs_data ? JSON.stringify(pdfjs_data) : null,
        annotationId,
        userId,
      ],
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Annotation not found or you do not have permission",
      });
    }

    res.json({
      success: true,
      message: "Annotation updated",
    });
 } catch (error) {
  console.error(
    "Save annotation error:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        "Failed to save annotation",
    });
  }
} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "ANNOTATION WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
});

// ============================================================
// DELETE ANNOTATION
// ============================================================

app.delete("/defense/annotations/by-pdfjs-uid/:pdfjsUid", async (req, res) => {
  let writeSlotAcquired = false;
let writeSlotDefenseRecordId = null;
let writeSlotUserId = null;
  try {
    if (!req.session.user) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    const userId = req.session.user.id;

    const pdfjsUid = req.params.pdfjsUid;

const defenseRecordId =
  req.query.defenseRecordId;

if (!defenseRecordId) {
  return res.status(400).json({
    success: false,
    message:
      "Missing defenseRecordId",
  });
}

const writePermission =
  await getDefenseWritePermission(
    defenseRecordId,
    userId
  );

if (!writePermission.allowed) {
  return rejectDefenseWrite(
    res,
    writePermission
  );
}
writeSlotDefenseRecordId =
  Number(defenseRecordId);

writeSlotUserId =
  Number(userId);

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,
    code:
      "DEFENSE_WRITE_CLOSED",
    message:
      "The defense is no longer accepting annotation changes.",
  });
}
// ============================================================
// GET ANNOTATION FIRST
// ============================================================

const [annotationRows] =
  await db.promise().query(
    `
    SELECT
        annotation_id,
        defense_record_id,
        user_id
    FROM defense_annotations
    WHERE defense_record_id = ?
      AND pdfjs_uid = ?
    LIMIT 1
    `,
    [
      defenseRecordId,
      pdfjsUid
    ]
  );


// ============================================================
// ALREADY DELETED
// ============================================================

if (!annotationRows.length) {
  return res.json({
    success: true,
    deleted: 0,
    alreadyDeleted: true,
  });
}


const annotation =
  annotationRows[0];

const user =
  req.session.user;


// ============================================================
// DEFAULT:
// USER CAN DELETE OWN ANNOTATION
// ============================================================

const isOwner =
  Number(annotation.user_id) ===
  Number(userId);

let canDelete =
  isOwner;


// ============================================================
// CHAIRPERSON
//
// RD:
//   Can delete annotations from any department.
//
// Department Chairperson:
//   Can delete annotations only from their department.
//
// Panelist:
//   Can only delete own annotation.
// ============================================================

if (
  user.role ===
  "Chairperson"
) {

  const [defenseRows] =
    await db.promise().query(
      `
      SELECT
          dr.group_id
      FROM defense_records dr
      WHERE dr.defense_record_id = ?
      LIMIT 1
      `,
      [
        defenseRecordId
      ]
    );


  if (!defenseRows.length) {
    return res.status(404).json({
      success: false,
      message:
        "Defense record not found.",
    });
  }


  const groupId =
    Number(
      defenseRows[0].group_id
    );


  canDelete =
    await verifyChairpersonGroupAccess(
      req,
      groupId
    );
}


// ============================================================
// FINAL PERMISSION CHECK
// ============================================================

if (!canDelete) {
  return res.status(403).json({
    success: false,
    message:
      "You do not have permission to delete this annotation.",
  });
}


// ============================================================
// DELETE ANNOTATION
// ============================================================

const [result] =
  await db.promise().query(
    `
    DELETE FROM defense_annotations
    WHERE defense_record_id = ?
      AND pdfjs_uid = ?
    `,
    [
      defenseRecordId,
      pdfjsUid
    ]
  );


return res.json({
  success: true,
  deleted: result.affectedRows,
});
 } catch (error) {
  console.error(
    "Save annotation error:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        "Failed to save annotation",
    });
  }
} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "ANNOTATION WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
});
app.delete("/defense/annotations/:annotationId", async (req, res) => {
  let writeSlotAcquired = false;
let writeSlotDefenseRecordId = null;
let writeSlotUserId = null;
  try {
    if (!req.session.user) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    const { annotationId } = req.params;
const userId =
  Number(
    req.session.user.id
  );

const [annotationRows] =
  await db.promise().query(
    `
    SELECT
        annotation_id,
        defense_record_id,
        user_id

    FROM defense_annotations

    WHERE
        annotation_id = ?

    LIMIT 1
    `,
    [
      annotationId
    ]
  );

// ==========================================
// ALREADY DELETED
// DELETE SHOULD BE IDEMPOTENT
// ==========================================

if (!annotationRows.length) {
  return res.json({
    success: true,
    deleted: true,
    alreadyDeleted: true,
  });
}

const annotation =
  annotationRows[0];

const user =
  req.session.user;

const isOwner =
  Number(annotation.user_id) ===
  Number(userId);

let canDelete =
  isOwner;


// ============================================================
// CHAIRPERSON PERMISSION
//
// RD Chairperson:
//   Any department.
//
// Department Chairperson:
//   Own department only.
//
// Panelist:
//   Own annotation only.
// ============================================================

if (
  user.role ===
  "Chairperson"
) {

  const [defenseRows] =
    await db.promise().query(
      `
      SELECT
          dr.group_id

      FROM defense_records dr

      WHERE
          dr.defense_record_id = ?

      LIMIT 1
      `,
      [
        annotation.defense_record_id
      ]
    );


  if (!defenseRows.length) {
    return res.status(404).json({
      success: false,
      message:
        "Defense record not found.",
    });
  }


  const groupId =
    Number(
      defenseRows[0].group_id
    );


  canDelete =
    await verifyChairpersonGroupAccess(
      req,
      groupId
    );
}


// ============================================================
// FINAL PERMISSION CHECK
// ============================================================

if (!canDelete) {
  return res.status(403).json({
    success: false,
    message:
      "You do not have permission to delete this annotation.",
  });
}

const writePermission =
  await getDefenseWritePermission(
    annotation.defense_record_id,
    userId
  );

if (!writePermission.allowed) {
  return rejectDefenseWrite(
    res,
    writePermission
  );
}
writeSlotDefenseRecordId =
  Number(
    annotation.defense_record_id
  );

writeSlotUserId =
  Number(userId);

writeSlotAcquired =
  await acquireDefenseWriteSlot(
    writeSlotDefenseRecordId,
    writeSlotUserId
  );

if (!writeSlotAcquired) {
  return res.status(409).json({
    success: false,
    code:
      "DEFENSE_WRITE_CLOSED",
    message:
      "The defense is no longer accepting annotation changes.",
  });
}
   const [result] =
  await db.promise().query(
    `
    DELETE FROM defense_annotations
    WHERE annotation_id = ?
    `,
    [
      annotationId
    ]
  );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Annotation not found.",
      });
    }

    res.json({
      success: true,
      deleted: true,
    });
 } catch (error) {
  console.error(
    "Save annotation error:",
    error
  );

  if (!res.headersSent) {
    return res.status(500).json({
      success: false,
      message:
        "Failed to save annotation",
    });
  }
} finally {
  if (
    writeSlotAcquired &&
    writeSlotDefenseRecordId &&
    writeSlotUserId
  ) {
    try {
      await releaseDefenseWriteSlot(
        writeSlotDefenseRecordId,
        writeSlotUserId
      );
    } catch (error) {
      console.error(
        "ANNOTATION WRITE SLOT RELEASE ERROR:",
        error
      );
    }
  }
}
});
//mic

const audioStorage = multer.diskStorage({
  destination(req, res, cb) {
    cb(null, "uploads/audio/");
  },

filename(req, file, cb) {
  const extension =
    path.extname(file.originalname || "") ||
    ".webm";

  cb(
    null,
    `${Date.now()}-${crypto.randomUUID()}${extension}`
  );
},
});

const uploadAudio = multer({
  storage: audioStorage,
});
let assemblyAIClientPromise =
  null;

async function getAssemblyAIClient() {
  if (
    !process.env.ASSEMBLYAI_API_KEY
  ) {
    throw new Error(
      "ASSEMBLYAI_API_KEY is missing from .env"
    );
  }

  if (!assemblyAIClientPromise) {
    assemblyAIClientPromise =
      import("assemblyai")
        .then(
          ({ AssemblyAI }) =>
            new AssemblyAI({
              apiKey:
                process.env
                  .ASSEMBLYAI_API_KEY,
            })
        );
  }

  return assemblyAIClientPromise;
}
async function submitDefenseToAssemblyAI(
  defenseRecordId
) {
  const safeDefenseRecordId =
    Number(defenseRecordId);

  if (
    !Number.isInteger(
      safeDefenseRecordId
    ) ||
    safeDefenseRecordId <= 0
  ) {
    throw new Error(
      "Invalid defense record ID."
    );
  }

  // ========================================================
  // GET FINAL RECORDING
  // ========================================================

  const [recordingRows] =
    await db.promise().query(
      `
      SELECT
          recording_id,
          defense_record_id,
          final_file_name,
          final_file_path,
          status

      FROM defense_recordings

      WHERE defense_record_id = ?
        AND status = 'READY'

      ORDER BY recording_id DESC

      LIMIT 1
      `,
      [safeDefenseRecordId]
    );

  if (!recordingRows.length) {
    throw new Error(
      "Final defense recording is not ready."
    );
  }

  const recording =
    recordingRows[0];

  const recordingId =
    Number(
      recording.recording_id
    );

  const absoluteAudioPath =
    path.resolve(
      __dirname,
      recording.final_file_path
    );

  if (
    !fs.existsSync(
      absoluteAudioPath
    )
  ) {
    throw new Error(
      "Final defense audio file was not found."
    );
  }

  // ========================================================
  // PREVENT DUPLICATE SUBMISSIONS
  // ========================================================

  const [existingJobs] =
    await db.promise().query(
      `
      SELECT
          transcription_job_id,
          provider_transcript_id,
          status

      FROM defense_transcription_jobs

      WHERE recording_id = ?

      LIMIT 1
      `,
      [recordingId]
    );

  if (
    existingJobs.length &&
    existingJobs[0]
      .provider_transcript_id
  ) {
    return {
      alreadySubmitted: true,

      transcriptId:
        existingJobs[0]
          .provider_transcript_id,

      status:
        existingJobs[0].status,
    };
  }

  // ========================================================
  // CREATE JOB
  // ========================================================

  if (!existingJobs.length) {
    await db.promise().query(
      `
      INSERT INTO defense_transcription_jobs
      (
          defense_record_id,
          recording_id,
          status
      )

      VALUES (?, ?, 'PENDING')
      `,
      [
        safeDefenseRecordId,
        recordingId,
      ]
    );
  }

  await db.promise().query(
    `
    UPDATE defense_records

    SET ai_processing_status =
        'TRANSCRIBING'

    WHERE defense_record_id = ?
    `,
    [safeDefenseRecordId]
  );

  // ========================================================
  // ASSEMBLYAI
  // ========================================================

  const client =
    await getAssemblyAIClient();

  const transcript =
    await client.transcripts.submit({
      audio:
        absoluteAudioPath,

      speech_models: [
        "universal-3-5-pro",
        "universal-2",
      ],

      language_detection:
        true,

      speaker_labels:
        true,

      prompt:
        "A college research defense discussion involving panelists, chairpersons, advisers, and student researchers. The discussion may contain English, Tagalog, or Taglish and academic research terminology.",

      keyterms_prompt: [
        "TheSync",
        "Copyleaks",
        "ISO 25010",
        "TF-IDF",
        "Dependency Parsing",
        "Conceptual Framework",
        "Theoretical Framework",
        "Research Methodology",
        "Sampling Technique",
        "Research Instrument",
        "Data Gathering Procedure",
        "Statistical Treatment",
        "General Objective",
        "Specific Objectives",
      ],

      webhook_url:
        "https://thesyncsystem.online/api/assemblyai/webhook",

      webhook_auth_header_name:
        "X-TheSync-Webhook-Secret",

      webhook_auth_header_value:
        process.env
          .ASSEMBLYAI_WEBHOOK_SECRET,
    });

  // ========================================================
  // SAVE ASSEMBLYAI ID
  // ========================================================

  await db.promise().query(
    `
    UPDATE defense_transcription_jobs

    SET
        provider_transcript_id = ?,
        status = 'QUEUED',
        submitted_at = NOW()

    WHERE recording_id = ?
    `,
    [
      transcript.id,
      recordingId,
    ]
  );

  return {
    success: true,

    transcriptionJobId:
      transcript.id,

    status:
      transcript.status,
  };
}
function formatDefenseTimestamp(
  milliseconds
) {
  const totalSeconds =
    Math.floor(
      Number(milliseconds || 0) /
        1000
    );

  const hours =
    Math.floor(
      totalSeconds / 3600
    );

  const minutes =
    Math.floor(
      (totalSeconds % 3600) /
        60
    );

  const seconds =
    totalSeconds % 60;

  return [
    hours,
    minutes,
    seconds,
  ]
    .map(
      number =>
        String(number).padStart(
          2,
          "0"
        )
    )
    .join(":");
}


async function getDefenseTranscriptForAnalysis(
  defenseRecordId
) {
  const [rows] =
    await db.promise().query(
      `
      SELECT
          du.utterance_id,
          du.speaker_label,
          du.start_ms,
          du.end_ms,
          du.transcript_text

      FROM defense_utterances du

      INNER JOIN defense_full_transcripts dft
          ON dft.full_transcript_id =
             du.full_transcript_id

      WHERE dft.defense_record_id = ?

      ORDER BY
          du.start_ms ASC,
          du.utterance_id ASC
      `,
      [defenseRecordId]
    );

  if (!rows.length) {
    throw new Error(
      "No defense utterances are available."
    );
  }

  const transcript =
    rows
      .map(row => {
        const start =
          formatDefenseTimestamp(
            row.start_ms
          );

        return (
          `[${start}] ` +
          `${row.speaker_label || "Speaker"}: ` +
          `${row.transcript_text}`
        );
      })
      .join("\n");

  return {
    transcript,
    utterances: rows,
  };
}
async function analyzeDefenseTranscriptWithLLM(
  defenseRecordId
) {
  const {
    transcript,
  } =
    await getDefenseTranscriptForAnalysis(
      defenseRecordId
    );

  const response =
    await fetch(
      "https://llm-gateway.assemblyai.com/v1/chat/completions",
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",

          authorization:
            process.env
              .ASSEMBLYAI_API_KEY,
        },

        body: JSON.stringify({
          model:
            "google/gemini-3.8-flash",

          temperature: 0.1,

          messages: [
            {
              role: "system",

              content: `
You analyze academic research defense transcripts.

Follow these rules strictly:

1. Use ONLY information explicitly supported by the transcript.
2. Never invent revisions, questions, recommendations, chapters, pages, speakers, or timestamps.
3. Preserve the speaker label supplied in the transcript.
4. Required revisions must represent actual corrective or action-oriented feedback.
5. If a chapter is not explicitly mentioned, use null.
6. Every extracted item must include transcript evidence.
7. Do not treat normal discussion as a required revision.
8. Do not assign real names to Speaker A, Speaker B, etc.
9. Be concise and academically appropriate.
10. Return only the requested structured result.
              `.trim(),
            },

            {
              role: "user",

              content:
                `Analyze this research defense transcript:\n\n${transcript}`,
            },
          ],

          response_format: {
            type: "json_schema",

            json_schema: {
              name:
                "defense_analysis",

              strict: true,

              schema: {
                type: "object",

                additionalProperties:
                  false,

                properties: {
                  overall_summary: {
                    type: "string",
                  },

                  key_points: {
                    type: "array",

                    items: {
                      type: "object",

                      additionalProperties:
                        false,

                      properties: {
                        title: {
                          type: "string",
                        },

                        description: {
                          type: "string",
                        },

                        speaker: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        timestamp: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        evidence: {
                          type: "string",
                        },
                      },

                      required: [
                        "title",
                        "description",
                        "speaker",
                        "timestamp",
                        "evidence",
                      ],
                    },
                  },

                  required_revisions: {
                    type: "array",

                    items: {
                      type: "object",

                      additionalProperties:
                        false,

                      properties: {
                        revision: {
                          type: "string",
                        },

                        category: {
                          type: "string",
                        },

                        chapter: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        speaker: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        timestamp: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        evidence: {
                          type: "string",
                        },
                      },

                      required: [
                        "revision",
                        "category",
                        "chapter",
                        "speaker",
                        "timestamp",
                        "evidence",
                      ],
                    },
                  },

                  questions_raised: {
                    type: "array",

                    items: {
                      type: "object",

                      additionalProperties:
                        false,

                      properties: {
                        question: {
                          type: "string",
                        },

                        speaker: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        timestamp: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        evidence: {
                          type: "string",
                        },
                      },

                      required: [
                        "question",
                        "speaker",
                        "timestamp",
                        "evidence",
                      ],
                    },
                  },

                  recommendations: {
                    type: "array",

                    items: {
                      type: "object",

                      additionalProperties:
                        false,

                      properties: {
                        recommendation: {
                          type: "string",
                        },

                        speaker: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        timestamp: {
                          type: [
                            "string",
                            "null",
                          ],
                        },

                        evidence: {
                          type: "string",
                        },
                      },

                      required: [
                        "recommendation",
                        "speaker",
                        "timestamp",
                        "evidence",
                      ],
                    },
                  },
                },

                required: [
                  "overall_summary",
                  "key_points",
                  "required_revisions",
                  "questions_raised",
                  "recommendations",
                ],
              },
            },
          },
        }),
      }
    );

  if (!response.ok) {
    const errorText =
      await response.text();

    throw new Error(
      `LLM analysis failed: ${errorText}`
    );
  }

  const result =
    await response.json();

  const rawContent =
    result?.choices?.[0]
      ?.message?.content;

  if (!rawContent) {
    throw new Error(
      "LLM Gateway returned no analysis."
    );
  }

  const analysis =
    typeof rawContent ===
    "string"
      ? JSON.parse(rawContent)
      : rawContent;

  return {
    model:
      "google/gemini-3.8-flash",

    analysis,
  };
}
async function processDefenseAnalysis(
  defenseRecordId
) {
  const safeId =
    Number(defenseRecordId);

  try {
    // Atomically claim this defense.
    const [claim] =
      await db.promise().query(
        `
        UPDATE defense_records

        SET ai_processing_status =
            'ANALYZING'

        WHERE
            defense_record_id = ?
            AND ai_processing_status =
                'TRANSCRIBED'
        `,
        [safeId]
      );

    if (
      claim.affectedRows === 0
    ) {
      return;
    }

    await db.promise().query(
      `
      INSERT INTO defense_ai_analysis
      (
          defense_record_id,
          status
      )

      VALUES (?, 'PROCESSING')

      ON DUPLICATE KEY UPDATE
          status = 'PROCESSING',
          error_message = NULL
      `,
      [safeId]
    );

    const {
      model,
      analysis,
    } =
      await analyzeDefenseTranscriptWithLLM(
        safeId
      );

    await db.promise().query(
      `
      UPDATE defense_ai_analysis

      SET
          status = 'COMPLETED',
          model = ?,
          overall_summary = ?,
          key_points_json = ?,
          required_revisions_json = ?,
          questions_json = ?,
          recommendations_json = ?,
          error_message = NULL,
          completed_at = NOW()

      WHERE defense_record_id = ?
      `,
      [
        model,

        analysis.overall_summary,

        JSON.stringify(
          analysis.key_points
        ),

        JSON.stringify(
          analysis.required_revisions
        ),

        JSON.stringify(
          analysis.questions_raised
        ),

        JSON.stringify(
          analysis.recommendations
        ),

        safeId,
      ]
    );
// ========================================================
// RUN EXISTING NLP OVER THE COMPLETE TRANSCRIPT
// ========================================================

await processDefenseKeyConcepts(
  safeId
);

// ========================================================
// EVERYTHING FINISHED
//
// AssemblyAI ✓
// LLM analysis ✓
// NLP key concepts ✓
// ========================================================

await db.promise().query(
  `
  UPDATE defense_ai_analysis

  SET
      status = 'COMPLETED',
      completed_at = NOW()

  WHERE defense_record_id = ?
  `,
  [safeId]
);

await db.promise().query(
  `
  UPDATE defense_records

  SET ai_processing_status =
      'COMPLETED'

  WHERE defense_record_id = ?
  `,
  [safeId]
);

  } catch (error) {
    console.error(
      "DEFENSE ANALYSIS ERROR:",
      error
    );

    await db.promise().query(
      `
      UPDATE defense_ai_analysis

      SET
          status = 'FAILED',
          error_message = ?

      WHERE defense_record_id = ?
      `,
      [
        String(
          error.message || error
        ).slice(0, 5000),

        safeId,
      ]
    ).catch(
      console.error
    );

    await db.promise().query(
      `
      UPDATE defense_records

      SET ai_processing_status =
          'FAILED'

      WHERE defense_record_id = ?
      `,
      [safeId]
    ).catch(
      console.error
    );
  }
}
let defenseAnalysisWorkerBusy =
  false;

async function runDefenseAnalysisWorker() {
  if (
    defenseAnalysisWorkerBusy
  ) {
    return;
  }

  defenseAnalysisWorkerBusy =
    true;

  try {
    const [rows] =
      await db.promise().query(
        `
        SELECT defense_record_id

        FROM defense_records

        WHERE ai_processing_status =
              'TRANSCRIBED'

        ORDER BY completed_at ASC

        LIMIT 1
        `
      );

    if (rows.length) {
      await processDefenseAnalysis(
        rows[0].defense_record_id
      );
    }

  } catch (error) {
    console.error(
      "DEFENSE ANALYSIS WORKER:",
      error
    );

  } finally {
    defenseAnalysisWorkerBusy =
      false;
  }
}

setInterval(
  () => {
    void runDefenseAnalysisWorker();
  },
  10000
);
app.post(
  "/chairperson/defense-transcription/start",

  isLoggedIn,

  requireChairpersonGroupAccess,

  async (req, res) => {
    try {
      const defenseRecordId =
        Number(
          req.body.defenseRecordId
        );

      if (
        !defenseRecordId
      ) {
        return res
          .status(400)
          .json({
            success: false,
            message:
              "Defense record ID is required.",
          });
      }
const groupId =
  Number(
    req.authorizedGroupId
  );

const [defenseRows] =
  await db.promise().query(
    `
    SELECT
        defense_record_id,
        group_id,
        status,
        ai_processing_status

    FROM defense_records

    WHERE
        defense_record_id = ?
        AND group_id = ?

    LIMIT 1
    `,
    [
      defenseRecordId,
      groupId,
    ]
  );

if (!defenseRows.length) {
  return res.status(404).json({
    success: false,
    message:
      "Defense record not found.",
  });
}

if (
  defenseRows[0].status !==
  "COMPLETED"
) {
  return res.status(409).json({
    success: false,

    message:
      "The defense must be completed before transcription can start.",
  });
}
      const result =
        await submitDefenseToAssemblyAI(
          defenseRecordId
        );

      return res.json(result);

    } catch (error) {
      console.error(
        "START ASSEMBLYAI TRANSCRIPTION ERROR:",
        error
      );

      const defenseRecordId =
        Number(
          req.body.defenseRecordId
        );

      if (defenseRecordId) {
        await db.promise().query(
          `
          UPDATE defense_records

          SET ai_processing_status =
              'FAILED'

          WHERE defense_record_id = ?
          `,
          [defenseRecordId]
        ).catch(console.error);
      }

      return res
        .status(500)
        .json({
          success: false,

          message:
            error.message ||
            "Unable to start transcription.",
        });
    }
  }
);
app.post(
  "/api/assemblyai/webhook",

  express.json(),

  async (req, res) => {
    try {
      // ======================================================
      // VERIFY WEBHOOK SECRET
      // ======================================================

      const receivedSecret =
        req.get(
          "X-TheSync-Webhook-Secret"
        );

      if (
        !receivedSecret ||
        receivedSecret !==
          process.env
            .ASSEMBLYAI_WEBHOOK_SECRET
      ) {
        return res.status(401).json({
          success: false,
        });
      }

      const transcriptId =
        String(
          req.body.transcript_id || ""
        ).trim();

      const status =
        String(
          req.body.status || ""
        ).trim();

      if (!transcriptId) {
        return res.status(400).json({
          success: false,
        });
      }

      // Acknowledge known job.
      const [jobRows] =
        await db.promise().query(
          `
          SELECT
              transcription_job_id,
              defense_record_id,
              recording_id

          FROM defense_transcription_jobs

          WHERE provider_transcript_id = ?

          LIMIT 1
          `,
          [transcriptId]
        );

      if (!jobRows.length) {
        return res.status(404).json({
          success: false,
        });
      }

      const job =
        jobRows[0];

      // ======================================================
      // ERROR
      // ======================================================

      if (status === "error") {
        const client =
          await getAssemblyAIClient();

        const transcript =
          await client.transcripts.get(
            transcriptId
          );

        await db.promise().query(
          `
          UPDATE defense_transcription_jobs

          SET
              status = 'FAILED',
              error_message = ?,
              completed_at = NOW()

          WHERE transcription_job_id = ?
          `,
          [
            transcript.error ||
              "AssemblyAI transcription failed.",

            job.transcription_job_id,
          ]
        );

        await db.promise().query(
          `
          UPDATE defense_records

          SET ai_processing_status =
              'FAILED'

          WHERE defense_record_id = ?
          `,
          [job.defense_record_id]
        );

        return res.json({
          success: true,
        });
      }

      // ======================================================
      // COMPLETED
      // ======================================================

      if (status === "completed") {
        const client =
          await getAssemblyAIClient();

        const transcript =
          await client.transcripts.get(
            transcriptId
          );

        const connection =
          await db.promise()
            .getConnection();

        try {
          await connection
            .beginTransaction();

          // ================================================
          // SAVE COMPLETE TRANSCRIPT
          // ================================================

          const [fullResult] =
            await connection.query(
              `
              INSERT INTO defense_full_transcripts
              (
                  defense_record_id,
                  recording_id,
                  provider_transcript_id,
                  full_text,
                  language_code,
                  confidence
              )

              VALUES (?, ?, ?, ?, ?, ?)

              ON DUPLICATE KEY UPDATE
                  provider_transcript_id =
                      VALUES(provider_transcript_id),

                  full_text =
                      VALUES(full_text),

                  language_code =
                      VALUES(language_code),

                  confidence =
                      VALUES(confidence)
              `,
              [
                job.defense_record_id,
                job.recording_id,
                transcriptId,
                transcript.text || "",
                transcript.language_code ||
                  null,
                transcript.confidence ||
                  null,
              ]
            );

          let fullTranscriptId =
            fullResult.insertId;

          if (!fullTranscriptId) {
            const [rows] =
              await connection.query(
                `
                SELECT full_transcript_id

                FROM defense_full_transcripts

                WHERE defense_record_id = ?

                LIMIT 1
                `,
                [
                  job.defense_record_id
                ]
              );

            fullTranscriptId =
              rows[0]
                .full_transcript_id;
          }

          // ================================================
          // REPLACE UTTERANCES
          // ================================================

          await connection.query(
            `
            DELETE FROM defense_utterances

            WHERE full_transcript_id = ?
            `,
            [fullTranscriptId]
          );

          const utterances =
            Array.isArray(
              transcript.utterances
            )
              ? transcript.utterances
              : [];

          for (
            const utterance
            of utterances
          ) {
            await connection.query(
              `
              INSERT INTO defense_utterances
              (
                  full_transcript_id,
                  speaker_label,
                  start_ms,
                  end_ms,
                  transcript_text,
                  confidence
              )

              VALUES (?, ?, ?, ?, ?, ?)
              `,
              [
                fullTranscriptId,

                utterance.speaker ||
                  null,

                Number(
                  utterance.start || 0
                ),

                Number(
                  utterance.end || 0
                ),

                utterance.text ||
                  "",

                utterance.confidence ||
                  null,
              ]
            );
          }

          await connection.query(
            `
            UPDATE defense_transcription_jobs

            SET
                status = 'COMPLETED',
                error_message = NULL,
                completed_at = NOW()

            WHERE transcription_job_id = ?
            `,
            [
              job.transcription_job_id
            ]
          );

          await connection.query(
            `
            UPDATE defense_records

            SET ai_processing_status =
                'TRANSCRIBED'

            WHERE defense_record_id = ?
            `,
            [
              job.defense_record_id
            ]
          );

          await connection.commit();

        } catch (error) {
          await connection.rollback();

          throw error;

        } finally {
          connection.release();
        }
      }

      return res.json({
        success: true,
      });

    } catch (error) {
      console.error(
        "ASSEMBLYAI WEBHOOK ERROR:",
        error
      );

      return res.status(500).json({
        success: false,
      });
    }
  }
);
async function extractDefenseKeyConceptsWithNlp(
  defenseRecordId
) {
  const safeDefenseRecordId =
    Number(defenseRecordId);

  if (
    !Number.isInteger(
      safeDefenseRecordId
    ) ||
    safeDefenseRecordId <= 0
  ) {
    throw new Error(
      "Invalid defense record ID."
    );
  }

  // ========================================================
  // GET COMPLETE TRANSCRIPT
  // ========================================================

  const [transcriptRows] =
    await db.promise().query(
      `
      SELECT
          full_transcript_id,
          full_text

      FROM defense_full_transcripts

      WHERE defense_record_id = ?

      LIMIT 1
      `,
      [safeDefenseRecordId]
    );

  if (!transcriptRows.length) {
    throw new Error(
      "Completed defense transcript was not found."
    );
  }

  const fullTranscript =
    String(
      transcriptRows[0].full_text || ""
    ).trim();

  if (!fullTranscript) {
    throw new Error(
      "Completed defense transcript is empty."
    );
  }

  // ========================================================
  // GET DIARIZED UTTERANCES
  // ========================================================

  const [utterances] =
    await db.promise().query(
      `
      SELECT
          du.utterance_id,
          du.speaker_label,
          du.start_ms,
          du.end_ms,
          du.transcript_text

      FROM defense_utterances du

      INNER JOIN defense_full_transcripts dft
          ON dft.full_transcript_id =
             du.full_transcript_id

      WHERE dft.defense_record_id = ?

      ORDER BY
          du.start_ms ASC,
          du.utterance_id ASC
      `,
      [safeDefenseRecordId]
    );

  // ========================================================
  // CALL PYTHON NLP SERVICE
  // ========================================================

  const controller =
    new AbortController();

  const timeout =
    setTimeout(
      () => {
        controller.abort();
      },
      180000
    );

  let response;

  try {
    response =
      await fetch(
        "http://127.0.0.1:8000/analyze-defense-transcript",
        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            defense_record_id:
              safeDefenseRecordId,

            transcript:
              fullTranscript,

            utterances:
              utterances.map(
                utterance => ({
                  utterance_id:
                    Number(
                      utterance.utterance_id
                    ),

                  speaker:
                    utterance.speaker_label ||
                    null,

                  start_ms:
                    Number(
                      utterance.start_ms || 0
                    ),

                  end_ms:
                    Number(
                      utterance.end_ms || 0
                    ),

                  text:
                    utterance.transcript_text ||
                    "",
                })
              ),
          }),

          signal:
            controller.signal,
        }
      );

  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const errorText =
      await response.text();

    throw new Error(
      errorText ||
      `NLP service returned HTTP ${response.status}.`
    );
  }

  const result =
    await response.json();

  const concepts =
    Array.isArray(
      result.concepts
    )
      ? result.concepts
      : [];

  return {
    concepts,
    utterances,
  };
}
async function saveDefenseKeyConcepts(
  defenseRecordId,
  concepts,
  validUtterances = []
) {
  const safeDefenseRecordId =
    Number(defenseRecordId);

  const connection =
    await db.promise()
      .getConnection();

  try {
    await connection
      .beginTransaction();

    // ======================================================
    // VALID UTTERANCE IDS
    // ======================================================

    const validUtteranceIds =
      new Set(
        validUtterances.map(
          row =>
            Number(
              row.utterance_id
            )
        )
      );

    // ======================================================
    // REMOVE PREVIOUS GENERATED CONCEPTS
    //
    // Mentions are deleted automatically through
    // ON DELETE CASCADE.
    // ======================================================

    await connection.query(
      `
      DELETE FROM defense_key_concepts

      WHERE defense_record_id = ?
      `,
      [safeDefenseRecordId]
    );

    // ======================================================
    // INSERT NEW CONCEPTS
    // ======================================================

    for (
      const conceptItem
      of concepts
    ) {
      const concept =
        String(
          conceptItem.concept || ""
        ).trim();

      const normalizedConcept =
        String(
          conceptItem
            .normalized_concept ||
          concept
        ).trim();

      if (
        !concept ||
        !normalizedConcept
      ) {
        continue;
      }

      const mentions =
        Array.isArray(
          conceptItem.mentions
        )
          ? conceptItem.mentions
          : [];

      const mentionCount =
        Math.max(
          1,
          Number(
            conceptItem
              .mention_count ||
            mentions.length ||
            1
          )
        );

      // ====================================================
      // INSERT CONCEPT
      // ====================================================

      const [conceptResult] =
        await connection.query(
          `
          INSERT INTO defense_key_concepts
          (
              defense_record_id,
              concept,
              normalized_concept,
              mention_count
          )

          VALUES (?, ?, ?, ?)
          `,
          [
            safeDefenseRecordId,
            concept,
            normalizedConcept,
            mentionCount,
          ]
        );

      const conceptId =
        conceptResult.insertId;

      // ====================================================
      // INSERT EVIDENCE / MENTIONS
      // ====================================================

      for (
        const mention
        of mentions
      ) {
        const requestedUtteranceId =
          Number(
            mention.utterance_id
          );

        const utteranceId =
          Number.isInteger(
            requestedUtteranceId
          ) &&
          validUtteranceIds.has(
            requestedUtteranceId
          )
            ? requestedUtteranceId
            : null;

        const timestampMsRaw =
          Number(
            mention.timestamp_ms
          );

        const timestampMs =
          Number.isFinite(
            timestampMsRaw
          )
            ? Math.max(
                0,
                Math.round(
                  timestampMsRaw
                )
              )
            : null;

        const sourceText =
          String(
            mention.source_text ||
            ""
          ).trim() ||
          null;

        await connection.query(
          `
          INSERT INTO defense_concept_mentions
          (
              concept_id,
              utterance_id,
              timestamp_ms,
              source_text
          )

          VALUES (?, ?, ?, ?)
          `,
          [
            conceptId,
            utteranceId,
            timestampMs,
            sourceText,
          ]
        );
      }
    }

    await connection.commit();

  } catch (error) {
    await connection.rollback();

    throw error;

  } finally {
    connection.release();
  }
}
async function processDefenseKeyConcepts(
  defenseRecordId
) {
  const {
    concepts,
    utterances,
  } =
    await extractDefenseKeyConceptsWithNlp(
      defenseRecordId
    );

  await saveDefenseKeyConcepts(
    defenseRecordId,
    concepts,
    utterances
  );

  console.log(
    "DEFENSE NLP COMPLETED:",
    {
      defenseRecordId,
      concepts:
        concepts.length,
    }
  );

  return concepts;
}
// ============================================================
// CHAIRPERSON - STORE DEFENSE RECORDING CHUNK
// ============================================================

app.post(
  "/chairperson/defense-recording/chunk",

  isLoggedIn,

  // groupId is inside multipart FormData,
  // so Multer must run before the access middleware.
  uploadAudio.single("audio"),

  requireChairpersonGroupAccess,

  async (req, res) => {
    let uploadedPath =
      req.file?.path || null;

    try {
      // ======================================================
      // USER / ROLE
      // ======================================================

      const user =
        req.session?.user;

      if (
        !user ||
        user.role !== "Chairperson"
      ) {
        if (uploadedPath) {
          fs.unlink(
            uploadedPath,
            () => {}
          );
        }

        return res.status(403).json({
          success: false,
          message:
            "Chairperson access only.",
        });
      }

      const chairpersonId =
        Number(user.id);

      // ======================================================
      // REQUEST VALUES
      // ======================================================

      const groupId =
        Number(
          req.authorizedGroupId
        );

      const defenseRecordId =
        Number(
          req.body.defenseRecordId
        );

      const sequence =
        Number(
          req.body.sequence
        );

      const chunkUuid =
        String(
          req.body.chunkUuid || ""
        ).trim();

      const isFinalChunk =
        String(
          req.body.isFinalChunk || ""
        ).toLowerCase() === "true";

      const chunkStartedAtRaw =
        String(
          req.body.chunkStartedAt || ""
        ).trim();

      // ======================================================
      // VALIDATION
      // ======================================================

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message:
            "Audio recording chunk is required.",
        });
      }

      if (
        !Number.isInteger(
          defenseRecordId
        ) ||
        defenseRecordId <= 0
      ) {
        throw new Error(
          "Invalid defense record ID."
        );
      }

      if (
        !Number.isInteger(groupId) ||
        groupId <= 0
      ) {
        throw new Error(
          "Invalid group ID."
        );
      }

      if (
        !Number.isInteger(sequence) ||
        sequence <= 0
      ) {
        throw new Error(
          "Invalid audio sequence."
        );
      }

      if (!chunkUuid) {
        throw new Error(
          "Audio chunk UUID is required."
        );
      }

      // ======================================================
      // CHECK DEFENSE
      //
      // FINALIZING is intentionally allowed because
      // the final recording chunk may arrive after
      // completion has started.
      // ======================================================

      const [defenseRows] =
        await db.promise().query(
          `
          SELECT
              defense_record_id,
              group_id,
              status

          FROM defense_records

          WHERE
              defense_record_id = ?
              AND group_id = ?
              AND status IN (
                  'ONGOING',
                  'FINALIZING'
              )

          LIMIT 1
          `,
          [
            defenseRecordId,
            groupId,
          ]
        );

      if (!defenseRows.length) {
        throw new Error(
          "Active defense session not found."
        );
      }

      // ======================================================
      // DUPLICATE CHUNK CHECK
      //
      // Browser retry may upload the same UUID again.
      // Do not create duplicate speech.
      // ======================================================

      const [existingChunkRows] =
        await db.promise().query(
          `
          SELECT
              chunk_id,
              recording_id,
              status

          FROM defense_recording_chunks

          WHERE chunk_uuid = ?

          LIMIT 1
          `,
          [chunkUuid]
        );

      if (
        existingChunkRows.length > 0
      ) {
        // The retry created another physical file.
        // Remove the duplicate upload.
        if (uploadedPath) {
          await fs.promises
            .unlink(uploadedPath)
            .catch(() => {});

          uploadedPath = null;
        }

        return res.json({
          success: true,
          duplicate: true,
          status: "STORED",
          chunkUuid,
        });
      }

      // ======================================================
      // FIND RECORDING SESSION
      // ======================================================

      const [recordingRows] =
        await db.promise().query(
          `
          SELECT
              recording_id,
              defense_record_id,
              recorded_by,
              status

          FROM defense_recordings

          WHERE defense_record_id = ?

          ORDER BY recording_id DESC

          LIMIT 1
          `,
          [defenseRecordId]
        );

      let recordingId;

      if (
        recordingRows.length === 0
      ) {
        // ====================================================
        // CREATE OFFICIAL RECORDING
        // ====================================================

        const [insertRecording] =
          await db.promise().query(
            `
            INSERT INTO defense_recordings
            (
                defense_record_id,
                group_id,
                recorded_by,
                status,
                started_at
            )

            VALUES
            (
                ?, ?, ?,
                'RECORDING',
                NOW()
            )
            `,
            [
              defenseRecordId,
              groupId,
              chairpersonId,
            ]
          );

        recordingId =
          insertRecording.insertId;
      } else {
        const recording =
          recordingRows[0];

        // ====================================================
        // ONLY ONE CHAIRPERSON IS THE OFFICIAL RECORDER
        // ====================================================

        if (
          Number(
            recording.recorded_by
          ) !== chairpersonId
        ) {
          throw new Error(
            "This defense is already being recorded by another Chairperson."
          );
        }

        recordingId =
          Number(
            recording.recording_id
          );
      }

      // ======================================================
      // CHUNK START TIME
      // ======================================================

      let chunkStartedAt =
        null;

      if (chunkStartedAtRaw) {
        const parsed =
          new Date(
            chunkStartedAtRaw
          );

        if (
          !Number.isNaN(
            parsed.getTime()
          )
        ) {
          chunkStartedAt =
            parsed;
        }
      }

      // ======================================================
      // FILE INFORMATION
      // ======================================================

      const storedFilePath =
        path
          .relative(
            __dirname,
            req.file.path
          )
          .replace(
            /\\/g,
            "/"
          );

      // ======================================================
      // STORE CHUNK
      // ======================================================

      await db.promise().query(
        `
        INSERT INTO defense_recording_chunks
        (
            recording_id,
            chunk_uuid,
            sequence_no,
            file_name,
            file_path,
            status,
            started_at,
            uploaded_at
        )

        VALUES
        (
            ?, ?, ?, ?, ?,
            'STORED',
            ?,
            NOW()
        )
        `,
        [
          recordingId,
          chunkUuid,
          sequence,
          req.file.filename,
          storedFilePath,
          chunkStartedAt,
        ]
      );

      // File must remain on disk.
      uploadedPath = null;

      console.log(
        "DEFENSE RECORDING CHUNK STORED:",
        {
          recordingId,
          defenseRecordId,
          groupId,
          sequence,
          chunkUuid,
          isFinalChunk,
        }
      );

      return res.json({
        success: true,

        status: "STORED",

        recordingId,
        defenseRecordId,
        chunkUuid,
        sequence,

        isFinalChunk,
      });

    } catch (error) {
      console.error(
        "STORE DEFENSE RECORDING CHUNK ERROR:",
        error
      );

      // Delete upload if database
      // processing did not succeed.
      if (uploadedPath) {
        await fs.promises
          .unlink(uploadedPath)
          .catch(() => {});
      }

      return res.status(500).json({
        success: false,

        message:
          error.message ||
          "Unable to store defense recording.",
      });
    }
  }
);

async function getExistingNlpComments(
  defenseRecordId
) {
  const [rows] =
    await db.promise().query(
      `
      SELECT
          comment_id,
          concept,
          comment
      FROM defense_comments
      WHERE
          defense_record_id = ?
          AND source = 'nlp'
          AND concept IS NOT NULL
          AND TRIM(concept) <> ''
      ORDER BY
          comment_id ASC
      `,
      [
        defenseRecordId
      ]
    );

  return rows;
}


// ------------------------------------------------------------
// FIND EXISTING NLP COMMENT
//
// First try the exact comment_id returned by Python.
// If that is unavailable, fall back to:
//
// defense_record_id + concept
// ------------------------------------------------------------

async function findExistingNlpComment(
  defenseRecordId,
  concept,
  preferredCommentId = null
) {
  const preferredId =
    Number(
      preferredCommentId
    );


  if (
    Number.isInteger(
      preferredId
    ) &&
    preferredId > 0
  ) {
    const [rows] =
      await db.promise().query(
        `
        SELECT
            comment_id,
            concept,
            comment
        FROM defense_comments
        WHERE
            comment_id = ?
            AND defense_record_id = ?
            AND source = 'nlp'
        LIMIT 1
        `,
        [
          preferredId,
          defenseRecordId
        ]
      );


    if (rows.length) {
      return rows[0];
    }
  }


  const cleanedConcept =
    String(
      concept || ""
    ).trim();


  if (!cleanedConcept) {
    return null;
  }


  const [rows] =
    await db.promise().query(
      `
      SELECT
          comment_id,
          concept,
          comment
      FROM defense_comments
      WHERE
          defense_record_id = ?
          AND source = 'nlp'
          AND LOWER(TRIM(concept)) =
              LOWER(TRIM(?))
      LIMIT 1
      `,
      [
        defenseRecordId,
        cleanedConcept
      ]
    );


  return rows.length
    ? rows[0]
    : null;
}


// ------------------------------------------------------------
// REGISTER COMMENT CONTRIBUTOR
//
// One consolidated comment can have multiple panelists.
//
// Example:
//
// General Objective
//   Panelist 1
//   Panelist 2
//   Panelist 4
// ------------------------------------------------------------

async function addDefenseCommentContributor(
  commentId,
  speakerId
) {
  const safeCommentId =
    Number(
      commentId
    );

  const safeSpeakerId =
    Number(
      speakerId
    );


  if (
    !Number.isInteger(
      safeCommentId
    ) ||
    safeCommentId <= 0 ||
    !Number.isInteger(
      safeSpeakerId
    ) ||
    safeSpeakerId <= 0
  ) {
    return;
  }


  await db.promise().query(
    `
    INSERT INTO defense_comment_speakers
    (
        comment_id,
        speaker_id
    )

    VALUES (?, ?)

    ON DUPLICATE KEY UPDATE
        speaker_id =
            VALUES(speaker_id)
    `,
    [
      safeCommentId,
      safeSpeakerId
    ]
  );
}


// ------------------------------------------------------------
// APPEND NEW INFORMATION TO EXISTING NLP CONCEPT
// ------------------------------------------------------------

async function mergeIntoExistingNlpComment({
  commentId,
  comment,
  chapter,
  pageNumber
}) {
  await db.promise().query(
    `
    UPDATE defense_comments

    SET
        comment =
            CASE

                WHEN LOCATE(
                    LOWER(TRIM(?)),
                    LOWER(comment)
                ) > 0

                THEN comment

                ELSE TRIM(
                    CONCAT(
                        comment,
                        ' ',
                        ?
                    )
                )

            END,

        chapter =
            COALESCE(
                chapter,
                ?
            ),

        page_number =
            COALESCE(
                page_number,
                ?
            )

    WHERE
        comment_id = ?
        AND source = 'nlp'
    `,
    [
      comment,
      comment,
      chapter,
      pageNumber,
      commentId
    ]
  );
}


// ------------------------------------------------------------
// UPDATE NLP PDF LOCATION ONLY WHEN NEW MATCH IS BETTER
// ------------------------------------------------------------

async function updateNlpMatchIfBetter({
  commentId,
  chapter,
  pageNumber,
  matchedSentence,
  sentenceSimilarity,
  matchScore
}) {

  const safeCommentId =
    Number(commentId);


  if (
    !Number.isInteger(safeCommentId) ||
    safeCommentId <= 0
  ) {
    return;
  }


  const cleanMatchedSentence =
    matchedSentence
      ? String(matchedSentence).trim()
      : "";


  const safeMatchScore =
    matchScore !== null &&
    matchScore !== undefined &&
    matchScore !== "" &&
    Number.isFinite(Number(matchScore))
      ? Number(matchScore)
      : null;


  const safeSentenceSimilarity =
    sentenceSimilarity !== null &&
    sentenceSimilarity !== undefined &&
    sentenceSimilarity !== "" &&
    Number.isFinite(Number(sentenceSimilarity))
      ? Number(sentenceSimilarity)
      : null;


  /*
   * No full manuscript sentence was found.
   * Keep the existing database location.
   */
  if (
    !cleanMatchedSentence ||
    safeMatchScore === null
  ) {
    return;
  }


  await db.promise().query(
    `
    UPDATE defense_comments

    SET

        chapter =
            CASE

                WHEN
                    match_score IS NULL
                    OR matched_sentence IS NULL
                    OR matched_sentence = ''
                    OR ? > match_score

                THEN COALESCE(
                    ?,
                    chapter
                )

                ELSE chapter

            END,


        page_number =
            CASE

                WHEN
                    match_score IS NULL
                    OR matched_sentence IS NULL
                    OR matched_sentence = ''
                    OR ? > match_score

                THEN COALESCE(
                    ?,
                    page_number
                )

                ELSE page_number

            END,


        matched_sentence =
            CASE

                WHEN
                    match_score IS NULL
                    OR matched_sentence IS NULL
                    OR matched_sentence = ''
                    OR ? > match_score

                THEN ?

                ELSE matched_sentence

            END,


        sentence_similarity =
            CASE

                WHEN
                    match_score IS NULL
                    OR matched_sentence IS NULL
                    OR matched_sentence = ''
                    OR ? > match_score

                THEN COALESCE(
                    ?,
                    sentence_similarity
                )

                ELSE sentence_similarity

            END,


        match_score =
            CASE

                WHEN
                    match_score IS NULL
                    OR matched_sentence IS NULL
                    OR matched_sentence = ''
                    OR ? > match_score

                THEN ?

                ELSE match_score

            END


    WHERE
        comment_id = ?
        AND source = 'nlp'
    `,
    [
      // chapter
      safeMatchScore,
      chapter,

      // page
      safeMatchScore,
      pageNumber,

      // matched sentence
      safeMatchScore,
      cleanMatchedSentence,

      // sentence similarity
      safeMatchScore,
      safeSentenceSimilarity,

      // match score
      safeMatchScore,
      safeMatchScore,

      // comment
      safeCommentId
    ]
  );


  console.log(
    "NLP MATCH CHECKED:",
    {
      commentId: safeCommentId,
      pageNumber,
      matchedSentence:
        cleanMatchedSentence,
      sentenceSimilarity:
        safeSentenceSimilarity,
      matchScore:
        safeMatchScore
    }
  );
}


// ------------------------------------------------------------
// INSERT NEW NLP CONCEPT
// ------------------------------------------------------------

async function insertOrMergeNlpComment({
  groupId,
  defenseRecordId,
  speakerId,
  transcriptId,
  concept,
  comment,
  chapter,
  pageNumber,
  matchedSentence,
  sentenceSimilarity,
  matchScore
}) {

  const [result] =
    await db.promise().query(
      `
      INSERT INTO defense_comments
      (
          group_id,
          defense_record_id,
          speaker_id,
          transcript_id,

          concept,
          comment,

          chapter,
          page_number,

          matched_sentence,
          sentence_similarity,
          match_score,

          source
      )

      VALUES
      (
          ?,
          ?,
          ?,
          ?,

          ?,
          ?,

          ?,
          ?,

          ?,
          ?,
          ?,

          'nlp'
      )

      ON DUPLICATE KEY UPDATE

          comment_id =
              LAST_INSERT_ID(
                  comment_id
              ),

          comment =
              CASE

                  WHEN LOCATE(
                      LOWER(
                          TRIM(
                              VALUES(comment)
                          )
                      ),
                      LOWER(comment)
                  ) > 0

                  THEN comment

                  ELSE TRIM(
                      CONCAT(
                          comment,
                          ' ',
                          VALUES(comment)
                      )
                  )

              END,

          chapter =
              COALESCE(
                  chapter,
                  VALUES(chapter)
              ),

          page_number =
              COALESCE(
                  page_number,
                  VALUES(page_number)
              )
      `,
      [
        groupId,
        defenseRecordId,
        speakerId,
        transcriptId,

        concept,
        comment,

        chapter,
        pageNumber,

        matchedSentence,
        sentenceSimilarity,
        matchScore
      ]
    );


  return result.insertId;
}


// ------------------------------------------------------------
// SAVE PYTHON NLP RESULTS
//
// Python now returns:
//
// action = insert
// action = support
// action = merge
//
// insert:
//   new Key Concept
//
// support:
//   same concept + same meaning
//   don't repeat comment text
//
// merge:
//   same concept + NEW useful information
//   append to existing comment
// ------------------------------------------------------------

async function saveConsolidatedNlpComments({
  groupId,
  defenseRecordId,
  speakerId,
  transcriptId,
  comments
}) {
  if (
    !Array.isArray(
      comments
    )
  ) {
    return;
  }


  for (
    const item
    of comments
  ) {
    const concept =
      String(
        item.concept || ""
      ).trim();


    const comment =
      String(
        item.comment || ""
      ).trim();


    if (
      !concept ||
      !comment
    ) {
      continue;
    }


    const action =
      String(
        item.action ||
        "insert"
      )
        .trim()
        .toLowerCase();


    const chapter =
      item.chapter
        ? String(
            item.chapter
          ).trim()
        : null;


    const rawPageNumber =
      item.page_number;


    let pageNumber =
      null;
// ======================================================
// MATCHED MANUSCRIPT SENTENCE
// ======================================================

const matchedSentence =
  item.matched_sentence
    ? String(
        item.matched_sentence
      ).trim()
    : null;


// ======================================================
// SENTENCE SIMILARITY
// ======================================================

let sentenceSimilarity =
  null;


if (
  item.sentence_similarity !== null &&
  item.sentence_similarity !== undefined &&
  item.sentence_similarity !== ""
) {

  const parsedSimilarity =
    Number(
      item.sentence_similarity
    );


  if (
    Number.isFinite(
      parsedSimilarity
    )
  ) {

    sentenceSimilarity =
      parsedSimilarity;
  }
}


// ======================================================
// COMBINED MATCH SCORE
// ======================================================

let matchScore =
  null;


if (
  item.match_score !== null &&
  item.match_score !== undefined &&
  item.match_score !== ""
) {

  const parsedMatchScore =
    Number(
      item.match_score
    );


  if (
    Number.isFinite(
      parsedMatchScore
    )
  ) {

    matchScore =
      parsedMatchScore;
  }
}

    if (
      rawPageNumber !== null &&
      rawPageNumber !== undefined &&
      rawPageNumber !== ""
    ) {
      const parsedPage =
        Number(
          rawPageNumber
        );


      if (
        Number.isInteger(
          parsedPage
        ) &&
        parsedPage > 0
      ) {
        pageNumber =
          parsedPage;
      }
    }


    // ======================================================
    // LOOK FOR EXISTING CONCEPT
    // ======================================================

    let existing =
      await findExistingNlpComment(
        defenseRecordId,
        concept,
        item.existing_comment_id
      );


    let commentId =
      existing
        ? Number(
            existing.comment_id
          )
        : null;


    // ======================================================
    // SUPPORT
    //
    // Same Key Concept + same meaning.
    //
    // Do NOT append repeated text.
    // Only remember that this speaker also raised it.
    // ======================================================

  if (
  action === "support" &&
  commentId
) {

  // Even if the comment meaning is duplicated,
  // this speaker may have produced a better
  // manuscript-sentence match.

  await updateNlpMatchIfBetter({
    commentId,
    chapter,
    pageNumber,
    matchedSentence,
    sentenceSimilarity,
    matchScore
  });


  await addDefenseCommentContributor(
    commentId,
    speakerId
  );


  console.log(
    "NLP COMMENT SUPPORT:",
    {
      defenseRecordId,
      commentId,
      concept,
      speakerId,
      matchedSentence,
      sentenceSimilarity,
      matchScore
    }
  );


  continue;
}


    // ======================================================
    // MERGE
    //
    // Same Key Concept but new useful information.
    // ======================================================

   if (
  action === "merge" &&
  commentId
) {

  await mergeIntoExistingNlpComment({
    commentId,
    comment,
    chapter,
    pageNumber
  });


  // Keep whichever manuscript sentence has
  // the strongest matching score.

  await updateNlpMatchIfBetter({
    commentId,
    chapter,
    pageNumber,
    matchedSentence,
    sentenceSimilarity,
    matchScore
  });


  await addDefenseCommentContributor(
    commentId,
    speakerId
  );


  console.log(
    "NLP COMMENT MERGED:",
    {
      defenseRecordId,
      commentId,
      concept,
      speakerId,
      comment,
      pageNumber,
      matchedSentence,
      sentenceSimilarity,
      matchScore
    }
  );


  continue;
}


    // ======================================================
    // INSERT
    //
    // Either:
    //
    // 1. genuinely new concept
    // 2. Python said support/merge but DB row disappeared
    // 3. concurrent request created the concept
    //
    // ON DUPLICATE KEY UPDATE handles #3.
    // ======================================================

commentId =
  await insertOrMergeNlpComment({
    groupId,
    defenseRecordId,
    speakerId,
    transcriptId,

    concept,
    comment,

    chapter,
    pageNumber,

    matchedSentence,
    sentenceSimilarity,
    matchScore
  });


// ======================================================
// KEEP STRONGEST MANUSCRIPT SENTENCE MATCH
// ======================================================

await updateNlpMatchIfBetter({
  commentId,
  chapter,
  pageNumber,
  matchedSentence,
  sentenceSimilarity,
  matchScore
});


await addDefenseCommentContributor(
  commentId,
  speakerId
);





    console.log(
      "NLP COMMENT CONSOLIDATED:",
      {
        action,
        defenseRecordId,
        commentId,
        concept,
        speakerId,
        comment,
        chapter,
        pageNumber
      }
    );
  }
}
// ============================================================
// DEFENSE AUDIO CHUNK RELIABILITY
// ============================================================

async function safelyDeleteAudioFile(
  audioPath,
) {
  if (!audioPath) {
    return;
  }

  try {
    await fs.promises.unlink(
      audioPath,
    );
  } catch (error) {
    if (
      error.code !== "ENOENT"
    ) {
      console.warn(
        "Unable to delete audio file:",
        error.message,
      );
    }
  }
}


function normalizeChunkStartedAt(
  value,
) {
  if (!value) {
    return null;
  }

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return null;
  }

  return date;
}


async function claimDefenseAudioChunk({
  chunkUuid,
  defenseRecordId,
  groupId,
  speakerId,
  sequence,
  chunkStartedAt,
  isFinalChunk,
  fileName,
}) {
  // ========================================================
  // TRY TO CREATE A BRAND-NEW PROCESSING ROW
  // ========================================================

  const [insertResult] =
    await db.promise().query(
      `
      INSERT IGNORE INTO defense_audio_chunks
      (
          chunk_uuid,
          defense_record_id,
          group_id,
          speaker_id,
          sequence_no,
          chunk_started_at,
          is_final_chunk,
          file_name,
          status,
          attempts
      )
      VALUES
      (
          ?, ?, ?, ?, ?, ?, ?, ?,
          'PROCESSING',
          1
      )
      `,
      [
        chunkUuid,
        defenseRecordId,
        groupId,
        speakerId,
        sequence,
        normalizeChunkStartedAt(
          chunkStartedAt,
        ),
        isFinalChunk
          ? 1
          : 0,
        fileName,
      ],
    );

  if (
    insertResult.affectedRows ===
    1
  ) {
    return "PROCESS";
  }

  // ========================================================
  // UUID ALREADY EXISTS
  // ========================================================

  const [existingRows] =
    await db.promise().query(
      `
      SELECT
          audio_chunk_id,
          status,
          updated_at
      FROM defense_audio_chunks
      WHERE chunk_uuid = ?
      LIMIT 1
      `,
      [chunkUuid],
    );

  if (!existingRows.length) {
    throw new Error(
      "Unable to find existing audio chunk.",
    );
  }

  const existing =
    existingRows[0];

  // Already successfully processed.
  if (
    existing.status ===
    "DONE"
  ) {
    return "DONE";
  }

  // A current request is already processing it.
  if (
    existing.status ===
    "PROCESSING"
  ) {
    const updatedTime =
      existing.updated_at
        ? new Date(
            existing.updated_at,
          ).getTime()
        : 0;

    const ageMs =
      Date.now() -
      updatedTime;

    // Not stale yet.
    if (
      updatedTime &&
      ageMs <
        2 * 60 * 1000
    ) {
      return "PROCESSING";
    }
  }

  // ========================================================
  // FAILED OR STALE PROCESSING CHUNK
  // TAKE OWNERSHIP AND RETRY
  // ========================================================

  const [retryResult] =
    await db.promise().query(
      `
      UPDATE defense_audio_chunks

      SET
          status = 'PROCESSING',
          attempts = attempts + 1,
          error_message = NULL,
          file_name = ?,
          sequence_no = ?,
          chunk_started_at = ?,
          is_final_chunk = ?

      WHERE
          chunk_uuid = ?
          AND
          (
              status = 'FAILED'

              OR

              (
                  status = 'PROCESSING'
                  AND
                  updated_at <
                      NOW(3) -
                      INTERVAL 2 MINUTE
              )
          )
      `,
      [
        fileName,
        sequence,
        normalizeChunkStartedAt(
          chunkStartedAt,
        ),
        isFinalChunk
          ? 1
          : 0,
        chunkUuid,
      ],
    );

  if (
    retryResult.affectedRows ===
    1
  ) {
    return "PROCESS";
  }

  return "PROCESSING";
}


async function markDefenseAudioChunkDone(
  chunkUuid,
) {
  await db.promise().query(
    `
    UPDATE defense_audio_chunks

    SET
        status = 'DONE',
        error_message = NULL,
        processed_at = NOW(3)

    WHERE chunk_uuid = ?
    `,
    [chunkUuid],
  );
}


async function markDefenseAudioChunkFailed(
  chunkUuid,
  error,
) {
  if (!chunkUuid) {
    return;
  }

  const errorMessage =
    String(
      error?.message ||
      error ||
      "Unknown audio processing error",
    ).slice(
      0,
      2000,
    );

  await db.promise().query(
    `
    UPDATE defense_audio_chunks

    SET
        status = 'FAILED',
        error_message = ?

    WHERE chunk_uuid = ?
    `,
    [
      errorMessage,
      chunkUuid,
    ],
  );
}
async function processDefenseAudioUpload(
  req,
  res,
  expectedRole,
) {
let audioPath =
  null;

let chunkClaimed =
  false;



  const chunkUuid =
    String(
      req.body.chunkUuid || "",
    ).trim();

  try {
    // ========================================================
    // USER
    // ========================================================

    if (
      !req.session.user ||
      req.session.user.role !==
        expectedRole
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Unauthorized.",
      });
    }

    const speakerId =
      Number(
        req.session.user.id,
      );

    // ========================================================
    // REQUEST VALUES
    // ========================================================

    const groupId =
      Number(
        req.body.groupId,
      );

    const defenseRecordId =
      Number(
        req.body.defenseRecordId,
      );

    const sequence =
      Number(
        req.body.sequence ||
          0,
      );

    const chunkStartedAt =
      req.body.chunkStartedAt ||
      null;

    const isFinalChunk =
      String(
        req.body.isFinalChunk ||
          "false",
      ).toLowerCase() ===
      "true";

    // ========================================================
    // VALIDATION
    // ========================================================

    if (!chunkUuid) {
      return res.status(400).json({
        success: false,
        message:
          "Audio chunk UUID is required.",
      });
    }

    if (
      !groupId ||
      Number.isNaN(groupId)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Group ID is required.",
      });
    }

    if (
      !defenseRecordId ||
      Number.isNaN(
        defenseRecordId,
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Defense record ID is required.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message:
          "No audio file uploaded.",
      });
    }

    // ========================================================
    // AUDIO FILE
    // ========================================================

    const filename =
      req.file.filename;

    audioPath =
      path.join(
        __dirname,
        "uploads",
        "audio",
        filename,
      );

    // ========================================================
    // VERIFY ONGOING DEFENSE
    // ========================================================

    const [defenseRows] =
      await db.promise().query(
        `
        SELECT
            defense_record_id,
            group_id,
            status,
            final_file_name

        FROM defense_records

        WHERE
            defense_record_id = ?
            AND
            group_id = ?
  AND
status IN (
    'ONGOING',
    'FINALIZING'
)

        LIMIT 1
        `,
        [
          defenseRecordId,
          groupId,
        ],
      );

    if (!defenseRows.length) {
      await safelyDeleteAudioFile(
        audioPath,
      );

      audioPath = null;

      return res.status(409).json({
        success: false,
        message:
          "The defense session is no longer active.",
      });
    }
const writePermission =
  await getDefenseWritePermission(
    defenseRecordId,
    speakerId
  );

if (!writePermission.allowed) {
  await safelyDeleteAudioFile(
    audioPath
  );

  audioPath =
    null;

  return rejectDefenseWrite(
    res,
    writePermission
  );
}


    // ========================================================
    // CLAIM THIS UUID
    // ========================================================

    const chunkAction =
      await claimDefenseAudioChunk({
        chunkUuid,
        defenseRecordId,
        groupId,
        speakerId,
        sequence,
        chunkStartedAt,
        isFinalChunk,
        fileName:
          filename,
      });

    // Already finished previously.
    if (
      chunkAction ===
      "DONE"
    ) {
      await safelyDeleteAudioFile(
        audioPath,
      );

      audioPath = null;

      return res.json({
        success: true,
        duplicate: true,
        chunkUuid,

        message:
          "Audio chunk was already processed.",
      });
    }

    // Another request still owns it.
    if (
      chunkAction ===
      "PROCESSING"
    ) {
      await safelyDeleteAudioFile(
        audioPath,
      );

      audioPath = null;

      return res.status(409).json({
        success: false,
        processing: true,
        chunkUuid,

        message:
          "This audio chunk is already being processed.",
      });
    }

    chunkClaimed =
      true;
// ========================================================
// IGNORE EMPTY / HEADER-ONLY AUDIO
//
// MediaRecorder can produce a tiny WebM header when it is
// stopped immediately after a new recording chunk starts.
// Such a file contains no usable speech and FFmpeg cannot
// decode it.
//
// Important:
// Mark the chunk DONE instead of FAILED so finalization
// does not retry the same unusable chunk forever.
// ========================================================

const uploadedAudioSize =
  Number(
    req.file?.size || 0
  );

const MIN_AUDIO_CHUNK_BYTES =
  512;

if (
  uploadedAudioSize <
  MIN_AUDIO_CHUNK_BYTES
) {
  console.warn(
    "Skipping empty/tiny defense audio chunk:",
    {
      chunkUuid,
      defenseRecordId,
      speakerId,
      sequence,
      isFinalChunk,
      size:
        uploadedAudioSize,
    }
  );

  await markDefenseAudioChunkDone(
    chunkUuid
  );

  await safelyDeleteAudioFile(
    audioPath
  );

  audioPath =
    null;

  return res.json({
    success: true,

    skipped: true,

    emptyAudio: true,

    chunkUuid,

    defenseRecordId,

    message:
      "Empty audio chunk skipped safely.",
  });
}
    // ========================================================
    // DEFENSE PDF
    // ========================================================

    let defensePdfPath =
      "";

    const finalFileName =
      defenseRows[0]
        .final_file_name;

    if (finalFileName) {
      const possiblePdfPath =
        path.join(
          __dirname,
          "uploads",
          "defense",
          finalFileName,
        );

      if (
        fs.existsSync(
          possiblePdfPath,
        )
      ) {
        defensePdfPath =
          possiblePdfPath;
      }
    }

    // ========================================================
    // READ AUDIO
    // ========================================================

    await fs.promises.access(
      audioPath,
    );

    const buffer =
      await fs.promises.readFile(
        audioPath,
      );

    const blob =
      new Blob(
        [buffer],
        {
          type:
            req.file.mimetype ||
            "audio/webm",
        },
      );

    // ========================================================
    // CURRENT COMMENTS
    // ========================================================

    const existingNlpComments =
      await getExistingNlpComments(
        defenseRecordId,
      );

    // ========================================================
    // WHISPER FORM
    // ========================================================

    const form =
      new FormData();

    form.append(
      "file",
      blob,
      filename,
    );

    form.append(
      "defense_record_id",
      String(
        defenseRecordId,
      ),
    );

    form.append(
      "speaker_id",
      String(
        speakerId,
      ),
    );

    form.append(
      "final_chunk",
      isFinalChunk
        ? "true"
        : "false",
    );

    form.append(
      "pdf_path",
      defensePdfPath,
    );

    form.append(
      "existing_comments",
      JSON.stringify(
        existingNlpComments,
      ),
    );

    // ========================================================
    // WHISPER TIMEOUT
    // ========================================================

    const controller =
      new AbortController();

    const whisperTimeout =
      setTimeout(
        function () {
          controller.abort();
        },
        180000,
      );

    let response;

    try {
      response =
        await fetch(
          "http://127.0.0.1:8000/transcribe",
          {
            method: "POST",
            body: form,
            signal:
              controller.signal,
          },
        );
    } finally {
      clearTimeout(
        whisperTimeout,
      );
    }

    if (!response.ok) {
      const errorText =
        await response.text();

      throw new Error(
        errorText ||
          `Whisper returned HTTP ${response.status}.`,
      );
    }

    const whisper =
      await response.json();

    const transcript =
      String(
        whisper.transcript ||
          "",
      ).trim();

    const comments =
      Array.isArray(
        whisper.comments,
      )
        ? whisper.comments
        : [];
// ========================================================
// FINAL DEFENSE STATUS CHECK
// DISCARD AUDIO IF FINALIZATION ALREADY STARTED
// ========================================================

const [latestDefenseRows] =
  await db.promise().query(
    `
    SELECT status
    FROM defense_records
    WHERE defense_record_id = ?
      AND group_id = ?
    LIMIT 1
    `,
    [
      defenseRecordId,
      groupId,
    ],
  );

const latestDefenseStatus =
  latestDefenseRows[0]?.status || null;

if (
  latestDefenseStatus !== "ONGOING"
) {
  console.log(
    "Discarding processed audio because defense is no longer ongoing:",
    {
      defenseRecordId,
      speakerId,
      chunkUuid,
      status: latestDefenseStatus,
    }
  );

  await markDefenseAudioChunkDone(
    chunkUuid
  );

  await safelyDeleteAudioFile(
    audioPath
  );

  audioPath = null;

  return res.json({
    success: true,
    discarded: true,
    reason:
      "DEFENSE_NO_LONGER_ONGOING",
    defenseRecordId,
    chunkUuid,
  });
}
    // ========================================================
    // SAVE TRANSCRIPT
    // ========================================================

    await db.promise().query(
      `
      INSERT INTO defense_transcripts
      (
          group_id,
          defense_record_id,
          speaker_id,
          transcript
      )

      VALUES (?, ?, ?, ?)

      ON DUPLICATE KEY UPDATE
          transcript =
              TRIM(
                  CONCAT(
                      transcript,
                      ' ',
                      VALUES(transcript)
                  )
              )
      `,
      [
        groupId,
        defenseRecordId,
        speakerId,
        transcript,
      ],
    );

    // ========================================================
    // GET TRANSCRIPT ID
    // ========================================================

    const [transcriptRows] =
      await db.promise().query(
        `
        SELECT
            transcript_id

        FROM defense_transcripts

        WHERE
            defense_record_id = ?
            AND
            speaker_id = ?

        LIMIT 1
        `,
        [
          defenseRecordId,
          speakerId,
        ],
      );

    if (!transcriptRows.length) {
      throw new Error(
        "Failed to find the saved transcript.",
      );
    }

    const transcriptId =
      transcriptRows[0]
        .transcript_id;

    // ========================================================
    // SAVE / MERGE COMMENTS
    // ========================================================

    await saveConsolidatedNlpComments({
      groupId,
      defenseRecordId,
      speakerId,
      transcriptId,
      comments,
    });

    // ========================================================
    // AUDIO CHUNK SUCCESS
    // ========================================================

    await markDefenseAudioChunkDone(
      chunkUuid,
    );

    await safelyDeleteAudioFile(
      audioPath,
    );

    audioPath = null;

    return res.json({
      success: true,

      chunkUuid,
      defenseRecordId,
      transcriptId,
      transcript,
      comments,
    });
  } catch (error) {
  console.error(
    `${expectedRole.toUpperCase()} UPLOAD AUDIO ERROR:`,
    error
  );

  if (
    chunkClaimed &&
    chunkUuid
  ) {
    await markDefenseAudioChunkFailed(
      chunkUuid,
      error
    ).catch(
      console.error
    );
  }

  if (audioPath) {
    await safelyDeleteAudioFile(
      audioPath
    );
  }

  return res.status(500).json({
    success: false,

    message:
      error.name ===
      "AbortError"
        ? "Audio processing timed out and will be retried."
        : (
            error.message ||
            "Failed to process audio."
          ),
  });
} 
}
app.post(
  "/chairperson/upload-audio",
  isLoggedIn,

  // Multer first because groupId is
  // contained in multipart form data.
  uploadAudio.single("audio"),

  requireChairpersonGroupAccess,

  async (req, res) => {
    return processDefenseAudioUpload(
      req,
      res,
      "Chairperson",
    );
  },
);

app.get("/chairperson/transcripts/:groupId", (req, res) => {
  db.query(
    `
SELECT
dt.transcript,
u.first_name,
u.last_name
FROM defense_transcripts dt
JOIN users u
ON dt.speaker_id=u.id
WHERE dt.group_id=?
ORDER BY dt.created_at
`,

    [req.params.groupId],

    (err, result) => {
      if (err) return res.status(500).json(err);

      res.json(result);
    },
  );
});

app.get(
  "/chairperson/defense-transcripts/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      // ==========================================
      // AUTHORIZATION
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      // ==========================================
      // CHECK DEFENSE EXISTS
      // ==========================================

      const [defenseRows] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        status
                    FROM defense_records
                    WHERE defense_record_id = ?
                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense record not found.",
        });
      }

      // ==========================================
      // GET TRANSCRIPTS FOR EXACT DEFENSE
      // ==========================================

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dt.transcript_id,
                        dt.defense_record_id,
                        dt.group_id,
                        dt.speaker_id,
                        dt.transcript,
                        dt.created_at,

                        u.first_name,
                        u.middle_initial,
                        u.last_name,
                        u.role,
                        u.department

                    FROM defense_transcripts dt

                    INNER JOIN users u
                        ON u.id =
                           dt.speaker_id

                    WHERE
                        dt.defense_record_id = ?

                    ORDER BY
                        dt.created_at ASC,
                        dt.transcript_id ASC
                    `,
        [defenseRecordId],
      );

      return res.json({
        success: true,

        defenseRecordId: defenseRecordId,

        transcripts: rows,
      });
    } catch (error) {
      console.error("Chairperson defense transcripts error:", error);

      return res.status(500).json({
        success: false,

        message: "Failed to load transcripts.",
      });
    }
  },
);

app.get("/chairperson/defense-comments/:groupId", (req, res) => {
  const groupId = req.params.groupId;

  db.query(
    `
            SELECT
                dc.comment_id,
                dc.concept,
                dc.comment,
                dc.source,
                dc.chapter,
                dc.page_number,
                dc.created_at,

u.first_name,
u.last_name,

COALESCE(
    NULLIF(
        (
            SELECT
                GROUP_CONCAT(
                    DISTINCT CONCAT_WS(
                        ' ',
                        contributor.first_name,
                        contributor.last_name
                    )

                    ORDER BY
                        contributor.first_name,
                        contributor.last_name

                    SEPARATOR ', '
                )

            FROM defense_comment_speakers dcs

            INNER JOIN users contributor
                ON contributor.id =
                   dcs.speaker_id

            WHERE
                dcs.comment_id =
                dc.comment_id
        ),
        ''
    ),

    CONCAT_WS(
        ' ',
        u.first_name,
        u.last_name
    )
) AS contributors

FROM defense_comments dc

            LEFT JOIN users u
                ON dc.speaker_id = u.id

            WHERE dc.group_id = ?

            ORDER BY dc.created_at ASC
            `,
    [groupId],

    (err, results) => {
      if (err) {
        console.log("Defense comments error:", err);

        return res.status(500).json({
          success: false,
          message: "Failed to load defense comments.",
        });
      }

      res.json(results);
    },
  );
});

app.post(
  "/panelist/upload-audio",
  isLoggedIn,
  uploadAudio.single("audio"),
  requirePanelistGroupAccess,
  async (req, res) => {
    return processDefenseAudioUpload(
      req,
      res,
      "Panelist",
    );
  },
);

app.get(
  "/panelist/defense-comments/:groupId",
  isLoggedIn,
  requirePanelistGroupAccess,
  (req, res) => {
    const groupId = req.params.groupId;

    if (!groupId) {
      return res.status(400).json({
        success: false,
        message: "Group ID is required.",
      });
    }

    db.query(
      `
            SELECT
                dc.comment_id,
                dc.concept,
                dc.comment,
                dc.source,
                dc.chapter,
                dc.page_number,
                dc.created_at,

                u.id AS speaker_id,
 u.first_name,
u.last_name,
u.role,

COALESCE(
    NULLIF(
        (
            SELECT
                GROUP_CONCAT(
                    DISTINCT CONCAT_WS(
                        ' ',
                        contributor.first_name,
                        contributor.last_name
                    )

                    ORDER BY
                        contributor.first_name,
                        contributor.last_name

                    SEPARATOR ', '
                )

            FROM defense_comment_speakers dcs

            INNER JOIN users contributor
                ON contributor.id =
                   dcs.speaker_id

            WHERE
                dcs.comment_id =
                dc.comment_id
        ),
        ''
    ),

    CONCAT_WS(
        ' ',
        u.first_name,
        u.last_name
    )
) AS contributors

FROM defense_comments dc

            LEFT JOIN users u
                ON dc.speaker_id = u.id

            WHERE dc.group_id = ?

            ORDER BY dc.created_at ASC
            `,
      [groupId],

      (err, results) => {
        if (err) {
          console.error("Panelist defense comments error:", err);

          return res.status(500).json({
            success: false,
            message: "Failed to load defense comments.",
          });
        }

        return res.json({
          success: true,
          comments: results,
        });
      },
    );
  },
);

app.get(
  "/panelist/transcripts/:groupId",
  isLoggedIn,
  requirePanelistGroupAccess,

  (req, res) => {
    db.query(
      `
            SELECT
                dt.transcript,
                u.first_name,
                u.last_name
            FROM defense_transcripts dt
            JOIN users u
                ON dt.speaker_id = u.id
            WHERE dt.group_id = ?
            ORDER BY dt.created_at
            `,
      [req.params.groupId],
      (err, result) => {
        if (err) {
          return res.status(500).json(err);
        }

        res.json(result);
      },
    );
  },
);

app.get("/student/transcripts/:groupId", isLoggedIn, (req, res) => {
  const groupId = Number(req.params.groupId);
  const studentId = req.session.user.id;

  console.log("=================================");
  console.log("STUDENT TRANSCRIPT REQUEST");
  console.log("Student ID:", studentId);
  console.log("Group ID:", groupId);
  console.log("=================================");

  if (!groupId || isNaN(groupId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid group ID",
    });
  }

  // First verify that the logged-in student
  // belongs to this group
  const accessSql = `
            SELECT group_id
            FROM group_members
            WHERE group_id = ?
            AND user_id = ?
            LIMIT 1
        `;

  db.query(accessSql, [groupId, studentId], (accessErr, accessResult) => {
    if (accessErr) {
      console.error("Error checking student group access:", accessErr);

      return res.status(500).json({
        success: false,
        message: "Failed to verify group access",
      });
    }

    if (accessResult.length === 0) {
      return res.status(403).json({
        success: false,
        message: "You are not a member of this group",
      });
    }

    // Student belongs to the group.
    // Now load ALL transcripts from that group.
    const transcriptSql = `
                    SELECT
                        dt.transcript_id,
                        dt.transcript,
                        dt.created_at,

                        u.id AS speaker_id,
                        u.first_name,
                        u.middle_initial,
                        u.last_name,
                        u.role,
                        u.department

                    FROM defense_transcripts dt

                    INNER JOIN users u
                        ON dt.speaker_id = u.id

                    WHERE dt.group_id = ?

                    ORDER BY dt.created_at ASC
                `;

    db.query(transcriptSql, [groupId], (err, result) => {
      if (err) {
        console.error("ERROR LOADING STUDENT TRANSCRIPTS:", err);

        return res.status(500).json({
          success: false,
          message: "Failed to load transcripts",
          error: err.message,
        });
      }

      console.log("TRANSCRIPTS FOUND:", result.length);

      console.log("TRANSCRIPT DATA:", result);

      return res.json({
        success: true,
        transcripts: result,
      });
    });
  });
});
app.get("/student/defense-session/:groupId", isLoggedIn, (req, res) => {
  const groupId = req.params.groupId;
  const studentId = req.session.user.id;

  const sql = `
            SELECT
                dr.defense_record_id,
                dr.title,
                dr.final_file_name,
                dr.status,

                g.group_id,
                g.title AS group_title

            FROM defense_records dr

            INNER JOIN \`groups\` g
                ON dr.group_id = g.group_id

            INNER JOIN group_members gm
                ON gm.group_id = g.group_id

            WHERE g.group_id = ?
            AND gm.user_id = ?
        `;

  db.query(sql, [groupId, studentId], (err, result) => {
    if (err) {
      console.error("Error loading student defense session:", err);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense session",
      });
    }

    if (result.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No defense session found.",
      });
    }

    res.json(result[0]);
  });
});

app.get(
  "/student/defense-comments/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Student") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const studentId = req.session.user.id;

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      // ==========================================
      // VERIFY STUDENT ACCESS
      // ==========================================

      const [accessRows] = await db.promise().query(
        `
                    SELECT
                        dr.group_id

                    FROM defense_records dr

                    INNER JOIN group_members gm
                        ON gm.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                        AND gm.user_id = ?

                    LIMIT 1
                    `,
        [defenseRecordId, studentId],
      );

      if (!accessRows.length) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this defense.",
        });
      }

      // ==========================================
      // COMMENTS FOR EXACT DEFENSE ONLY
      // ==========================================

      const [comments] = await db.promise().query(
        `
                  SELECT
    dc.comment_id,
    dc.concept,
    dc.comment,
    dc.source,
    dc.chapter,
    dc.page_number,

    dc.student_done,
    dc.student_done_by,
    dc.student_done_at,

    dc.verified_done,
    dc.verified_by,
    dc.verified_at,

    dc.created_at,

    u.id AS speaker_id,
u.first_name,
u.last_name,
u.role,

COALESCE(
    NULLIF(
        (
            SELECT
                GROUP_CONCAT(
                    DISTINCT CONCAT_WS(
                        ' ',
                        contributor.first_name,
                        contributor.last_name
                    )

                    ORDER BY
                        contributor.first_name,
                        contributor.last_name

                    SEPARATOR ', '
                )

            FROM defense_comment_speakers dcs

            INNER JOIN users contributor
                ON contributor.id =
                   dcs.speaker_id

            WHERE
                dcs.comment_id =
                dc.comment_id
        ),
        ''
    ),

    CONCAT_WS(
        ' ',
        u.first_name,
        u.last_name
    )
) AS contributors

FROM defense_comments dc

LEFT JOIN users u
    ON u.id = dc.speaker_id

WHERE dc.defense_record_id = ?

ORDER BY
    dc.created_at ASC,
    dc.comment_id ASC
                    `,
        [defenseRecordId],
      );

      return res.json({
        success: true,
        comments,
      });
    } catch (error) {
      console.error("Student defense comments error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense comments.",
      });
    }
  },
);

app.get(
  "/student/defense-transcripts/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Student") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const studentId = req.session.user.id;

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      // ==========================================
      // VERIFY ACCESS
      // ==========================================

      const [accessRows] = await db.promise().query(
        `
                    SELECT
                        dr.group_id,
                        g.title

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    INNER JOIN group_members gm
                        ON gm.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                        AND gm.user_id = ?

                    LIMIT 1
                    `,
        [defenseRecordId, studentId],
      );

      if (!accessRows.length) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this defense.",
        });
      }

      // ==========================================
      // EXACT DEFENSE TRANSCRIPTS
      // ==========================================

      const [transcripts] = await db.promise().query(
        `
                    SELECT
                        dt.transcript_id,
                        dt.defense_record_id,
                        dt.group_id,
                        dt.transcript,
                        dt.created_at,

                        u.id AS speaker_id,
                        u.first_name,
                        u.middle_initial,
                        u.last_name,
                        u.role,
                        u.department

                    FROM defense_transcripts dt

                    INNER JOIN users u
                        ON u.id =
                           dt.speaker_id

                    WHERE
                        dt.defense_record_id = ?

                    ORDER BY
                        dt.created_at ASC,
                        dt.transcript_id ASC
                    `,
        [defenseRecordId],
      );

      return res.json({
        success: true,

        group_id: accessRows[0].group_id,

        title: accessRows[0].title,

        defenseRecordId,

        transcripts,
      });
    } catch (error) {
      console.error("Student defense transcript error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load transcripts.",
      });
    }
  },
);

app.get(
  "/panelist/defense-transcripts/:defenseRecordId",
  isLoggedIn,
  requirePanelistDefenseRecordAccess,
  async (req, res) => {
    try {
      // ==========================================
      // AUTHORIZATION
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      // ==========================================
      // CHECK DEFENSE
      // ==========================================

      const [defenseRows] = await db.promise().query(
        `
                    SELECT
                        defense_record_id,
                        group_id,
                        status
                    FROM defense_records
                    WHERE defense_record_id = ?
                    LIMIT 1
                    `,
        [defenseRecordId],
      );

      if (!defenseRows.length) {
        return res.status(404).json({
          success: false,
          message: "Defense record not found.",
        });
      }

      // ==========================================
      // LOAD TRANSCRIPTS FOR EXACT DEFENSE
      // ==========================================

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dt.transcript_id,
                        dt.group_id,
                        dt.defense_record_id,
                        dt.speaker_id,
                        dt.transcript,
                        dt.created_at,

                        u.first_name,
                        u.middle_initial,
                        u.last_name,
                        u.role,
                        u.department

                    FROM defense_transcripts dt

                    INNER JOIN users u
                        ON u.id =
                           dt.speaker_id

                    WHERE
                        dt.defense_record_id = ?

                    ORDER BY
                        dt.created_at ASC,
                        dt.transcript_id ASC
                    `,
        [defenseRecordId],
      );

      return res.json({
        success: true,

        defenseRecordId: defenseRecordId,

        transcripts: rows,
      });
    } catch (error) {
      console.error("Panelist defense transcripts error:", error);

      return res.status(500).json({
        success: false,

        message: "Failed to load transcripts.",
      });
    }
  },
);

app.get(
  "/student/defense-report/:defenseRecordId",
  isLoggedIn,
  async (req, res) => {
    try {
      // ==========================================
      // AUTH
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Student") {
        return res.status(403).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const defenseRecordId = Number(req.params.defenseRecordId);

      const studentId = req.session.user.id;

      if (!defenseRecordId || Number.isNaN(defenseRecordId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid defense record ID.",
        });
      }

      // ==========================================
      // LOAD EXACT COMPLETED DEFENSE
      // AND VERIFY STUDENT MEMBERSHIP
      // ==========================================

      const [rows] = await db.promise().query(
        `
                    SELECT
                        dr.defense_record_id,
                        dr.group_id,

                        g.title AS group_title,

                        dr.title,
                        dr.activity_name,
                        dr.remarks,

                        dr.final_file_name,
                        dr.annotated_file_name,

                        dr.status,
                        dr.uploaded_at,
                        dr.started_at,
                        dr.completed_at

                    FROM defense_records dr

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           dr.group_id

                    INNER JOIN group_members gm
                        ON gm.group_id =
                           dr.group_id

                    WHERE
                        dr.defense_record_id = ?

                        AND gm.user_id = ?

                        AND dr.status =
                            'COMPLETED'

                    LIMIT 1
                    `,
        [defenseRecordId, studentId],
      );

      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message:
            "Completed defense report not found or you do not have access.",
        });
      }

      return res.json({
        success: true,
        defense: rows[0],
      });
    } catch (error) {
      console.error("Student defense report error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load defense report.",
      });
    }
  },
);
//google
app.get("/google/login", (req, res) => {
  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",

    prompt: "consent",

    scope: ["https://www.googleapis.com/auth/drive"],
  });

  res.redirect(url);
});

app.get("/oauth2callback", async (req, res) => {
  const code = req.query.code;

  if (!code) {
    return res.status(400).send("Authorization code was not provided.");
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);

    // Preserve an existing refresh token
    // if Google does not return another one.

    let existingTokens = {};

    if (fs.existsSync(TOKEN_PATH)) {
      try {
        existingTokens = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf8"));
      } catch (error) {
        existingTokens = {};
      }
    }

    const finalTokens = {
      ...existingTokens,
      ...tokens,
    };

    if (!tokens.refresh_token && existingTokens.refresh_token) {
      finalTokens.refresh_token = existingTokens.refresh_token;
    }

    oauth2Client.setCredentials(finalTokens);

    fs.writeFileSync(TOKEN_PATH, JSON.stringify(finalTokens, null, 2));

    console.log("=================================");

    console.log("GOOGLE DRIVE CONNECTED");

    console.log("Refresh token available:", Boolean(finalTokens.refresh_token));

    console.log("=================================");

    res.send(`
                <h2>Google Drive Connected Successfully!</h2>

                <p>
                    Google Drive authentication has been saved.
                </p>

                <p>
                    You may now close this page.
                </p>
            `);
  } catch (error) {
    console.error(
      "GOOGLE OAUTH ERROR:",
      error.response?.data || error.message || error,
    );

    res.status(500).send("Google Drive authentication failed.");
  }
});

//COPYLEAKS
const {

    submitManuscriptToCopyleaks,

    getCopyleaksCreditBalance,

    startCopyleaksPriceCheckedScan,

    exportCopyleaksDetailedResults,

    exportCopyleaksPdfOnly

} = require(
    "./services/copyleaksService"
);

const plagiarismUploadDirectory = path.join(__dirname, "uploads", "plagiarism");

if (!fs.existsSync(plagiarismUploadDirectory)) {
  fs.mkdirSync(plagiarismUploadDirectory, {
    recursive: true,
  });
}

function handlePlagiarismUpload(req, res, next) {
  uploadPlagiarismManuscript.single("manuscript")(req, res, function (error) {
    if (error) {
      console.error("PLAGIARISM UPLOAD ERROR:", error);

      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          success: false,
          message: "The PDF file must not exceed 50 MB.",
        });
      }

      return res.status(400).json({
        success: false,
        message: error.message || "Invalid plagiarism manuscript.",
      });
    }

    next();
  });
}

const plagiarismStorage = multer.diskStorage({
  destination: function (req, file, callback) {
    callback(null, plagiarismUploadDirectory);
  },

  filename: function (req, file, callback) {
    const extension = path.extname(file.originalname).toLowerCase();

    const randomPart = Math.random().toString(36).substring(2, 10);

    const storedFileName = `plagiarism-${Date.now()}-${randomPart}${extension}`;

    callback(null, storedFileName);
  },
});

const uploadPlagiarismManuscript = multer({
  storage: plagiarismStorage,

  limits: {
    fileSize: 50 * 1024 * 1024,
  },

  fileFilter: function (req, file, callback) {
    const extension = path.extname(file.originalname).toLowerCase();

    if (extension !== ".pdf") {
      return callback(new Error("Only PDF files are allowed."));
    }

    callback(null, true);
  },
});

function collectCopyleaksResultIds(completedData) {
  const collections = [
    completedData?.results?.internet,

    completedData?.results?.database,

    completedData?.results?.batch,

    completedData?.results?.repositories,
  ];

  return [
    ...new Set(
      collections

        .filter(Array.isArray)

        .flat()

        .map((result) => result?.id)

        .filter((id) => id !== null && id !== undefined)

        .map((id) => String(id)),
    ),
  ];
}
async function canUserAccessPlagiarismGroup(req, groupId) {
  if (!req.session.user) {
    return false;
  }

  const user = req.session.user;

  // ==========================================
  // CHAIRPERSON
  // ==========================================

  if (user.role === "Chairperson") {
    return await verifyChairpersonGroupAccess(req, groupId);
  }

  // ==========================================
  // STUDENT
  // ==========================================

  if (user.role === "Student") {
    const [rows] = await db.promise().query(
      `
                SELECT 1

                FROM group_members

                WHERE
                    group_id = ?
                    AND user_id = ?

                LIMIT 1
                `,
      [groupId, user.id],
    );

    return rows.length > 0;
  }

  // ==========================================
  // PANELIST
  // ==========================================

  if (user.role === "Panelist") {
    /*
     * This uses the same rule you described
     * for manuscript access:
     *
     * adviser OR explicitly added
     * to People Who Has Access.
     */

    const [rows] = await db.promise().query(
      `
                SELECT
                    g.group_id

                FROM \`groups\` g

                LEFT JOIN group_access_users gau
                    ON gau.group_id =
                       g.group_id
                    AND gau.user_id = ?

                WHERE
                    g.group_id = ?

                    AND (
                        g.adviser_id = ?
                        OR gau.user_id IS NOT NULL
                    )

                LIMIT 1
                `,
      [user.id, groupId, user.id],
    );

    return rows.length > 0;
  }

  return false;
}

function hostedReportCors(req, res, next) {
  res.setHeader("Access-Control-Allow-Origin", "https://report.sand-box.info");

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-TheSync-Report-Token",
  );

  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");

  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
}

function safeTokenEqual(provided, expected) {
  if (!provided || !expected) {
    return false;
  }

  const providedBuffer = Buffer.from(String(provided));

  const expectedBuffer = Buffer.from(String(expected));

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

async function verifyHostedReportToken(req, res, next) {
  try {
    const token = req.get("X-TheSync-Report-Token");

    const recordId = parseInt(req.params.recordId, 10);

    const [rows] = await db.promise().query(
      `
                SELECT
                    id,
                    report_access_token

                FROM copyleaks_scans

                WHERE id = ?

                LIMIT 1
                `,
      [recordId],
    );

    if (!rows.length) {
      return res.sendStatus(404);
    }

    if (!safeTokenEqual(token, rows[0].report_access_token)) {
      return res.sendStatus(403);
    }

    req.hostedCopyleaksScan = rows[0];

    next();
  } catch (error) {
    console.error("HOSTED REPORT TOKEN ERROR:", error);

    return res.sendStatus(500);
  }
}
async function startDetailedCopyleaksExport(scan) {
  /*
   * Never export twice.
   */
  if (
    scan.export_status === "processing" ||
    scan.export_status === "completed"
  ) {
    return;
  }

  let completedData;

  try {
    completedData =
      typeof scan.result_json === "string"
        ? JSON.parse(scan.result_json)
        : scan.result_json;
  } catch {
    throw new Error("Invalid stored Copyleaks completed result.");
  }

  const resultIds = collectCopyleaksResultIds(completedData);

  const exportId =
    scan.export_id || `exp-${scan.id}-${Date.now().toString(36)}`;

await db.promise().query(
  `
        UPDATE copyleaks_scans

        SET
            export_id = ?,
            export_status = 'processing',
            pdf_report_status = 'processing'

        WHERE id = ?
        `,
  [
    exportId,
    scan.id
  ],
);

  try {
    await exportCopyleaksDetailedResults({
      scanId: scan.scan_id,

      exportId,

      resultIds,
    });
  } catch (error) {
await db.promise().query(
  `
        UPDATE copyleaks_scans

        SET
            export_status = 'error',
            pdf_report_status = 'error'

        WHERE id = ?
        `,
  [
    scan.id
  ],
);

    throw error;
  }
}
function scheduleCopyleaksPdfRetry(
    scanId,
    previousExportId
) {

    const retryMatch =
        String(
            previousExportId || ""
        ).match(
            /-r(\d+)-/
        );


    const currentRetry =
        retryMatch
            ? Number(
                retryMatch[1]
            )
            : 0;


    // Maximum 3 application-level PDF retries.
    if (
        currentRetry >= 3
    ) {

        console.error(
            "COPYLEAKS PDF RETRY LIMIT REACHED:",
            scanId
        );


        db.promise()
            .query(
                `
                UPDATE copyleaks_scans

                SET
                    pdf_report_status = 'error'

                WHERE
                    scan_id = ?
                    AND pdf_report_status <> 'completed'
                `,
                [
                    scanId
                ]
            )
            .catch(
                (error) => {

                    console.error(
                        "COPYLEAKS PDF FINAL STATUS ERROR:",
                        error
                    );

                }
            );


        return;

    }


    const nextRetry =
        currentRetry + 1;


    const retryDelays = [
        60000,
        120000,
        180000
    ];


    const retryDelay =
        retryDelays[
            Math.min(
                nextRetry - 1,
                retryDelays.length - 1
            )
        ];


    console.log(
        `COPYLEAKS PDF RETRY ${nextRetry} SCHEDULED:`,
        scanId
    );


    console.log(
        `COPYLEAKS PDF RETRY ${nextRetry} WILL RUN IN ${retryDelay / 1000} SECONDS`
    );


    setTimeout(
        async () => {

            try {

                const [rows] =
                    await db.promise().query(
                        `
                        SELECT
                            id,
                            scan_id,
                            pdf_report_status

                        FROM copyleaks_scans

                        WHERE scan_id = ?

                        LIMIT 1
                        `,
                        [
                            scanId
                        ]
                    );


                if (!rows.length) {

                    console.warn(
                        "COPYLEAKS PDF RETRY SCAN NOT FOUND:",
                        scanId
                    );

                    return;

                }


                const scan =
                    rows[0];


                if (
                    scan.pdf_report_status ===
                    "completed"
                ) {

                    console.log(
                        "COPYLEAKS PDF ALREADY COMPLETED:",
                        scanId
                    );

                    return;

                }


                const retryExportId =
                    `exp-${scan.id}-r${nextRetry}-${Date.now().toString(36)}`;


                await db.promise().query(
                    `
                    UPDATE copyleaks_scans

                    SET
                        export_id = ?,
                        pdf_report_status = 'processing'

                    WHERE id = ?
                    `,
                    [
                        retryExportId,
                        scan.id
                    ]
                );


                console.log(
                    `COPYLEAKS PDF RETRY ${nextRetry} STARTED:`,
                    retryExportId
                );


                await exportCopyleaksPdfOnly({

                    scanId:
                        scan.scan_id,

                    exportId:
                        retryExportId

                });

            }
          catch (error) {

    console.error(
        "COPYLEAKS PDF RETRY ERROR:",
        error
    );


    await db.promise().query(
        `
        UPDATE copyleaks_scans

        SET
            pdf_report_status = 'error'

        WHERE
            scan_id = ?
            AND pdf_report_status <> 'completed'
        `,
        [
            scanId
        ]
    );

}

        },

        retryDelay
    );

}
// ==========================================
// COPYLEAKS WEBHOOK
// ==========================================

app.post("/api/copyleaks/webhook/:status/:scanId", async (req, res) => {
  try {
    // ==========================================
    // VERIFY COPYLEAKS WEBHOOK SECRET
    // ==========================================

    const webhookSecret = req.get("X-Copyleaks-Webhook-Secret");

    if (
      !process.env.COPYLEAKS_WEBHOOK_SECRET ||
      webhookSecret !== process.env.COPYLEAKS_WEBHOOK_SECRET
    ) {
      console.warn("INVALID COPYLEAKS WEBHOOK SECRET");

      return res.status(401).json({
        success: false,
      });
    }

    // ==========================================
    // PARAMETERS
    // ==========================================

    const { status, scanId } = req.params;

    const normalizedStatus = String(status).toLowerCase();

    console.log("================================");

    console.log("COPYLEAKS WEBHOOK");

    console.log("STATUS:", normalizedStatus);

    console.log("SCAN ID:", scanId);

    console.log("BODY:", JSON.stringify(req.body, null, 2));

    console.log("================================");
// ==========================================
// PRICE CHECK COMPLETED
// ==========================================

if (
    normalizedStatus ===
    "creditschecked"
) {

    const totalWords =
        Number(
            req.body
                ?.scannedDocument
                ?.totalWords ||
            0
        );


    const requiredCredits =
        Number(
            req.body?.credits ??
            req.body
                ?.scannedDocument
                ?.expectedCredits ??
            0
        );


    console.log(
        "COPYLEAKS PRICE CHECK COMPLETED"
    );

    console.log(
        "WORDS:",
        totalWords
    );

    console.log(
        "REQUIRED CREDITS:",
        requiredCredits
    );


    const [updateResult] =
        await db.promise().query(
            `
            UPDATE plagiarism_submissions

            SET
                copyleaks_word_count = ?,
                copyleaks_required_credits = ?,
                copyleaks_price_checked_at = NOW()

            WHERE
                copyleaks_precheck_scan_id = ?
            `,
            [
                totalWords,
                requiredCredits,
                scanId
            ]
        );


    if (
        updateResult.affectedRows ===
        0
    ) {

        console.warn(
            "COPYLEAKS PRICE CHECK SUBMISSION NOT FOUND:",
            scanId
        );


        return res.status(404).json({
            success:
                false,

            message:
                "Price-check submission not found."
        });

    }


    return res.status(200).json({
        success:
            true
    });

}
    // ==========================================
    // FIND SCAN
    // ==========================================

    const [existingScans] = await db.promise().query(
      `
SELECT
    id,
    submission_id,
    scan_id,
    status,
    result_json,
    export_id,
    export_status
FROM copyleaks_scans

                    WHERE scan_id = ?

                    LIMIT 1
                    `,
      [scanId],
    );

if (
    !existingScans.length
) {

    /*
     * This may be a price-check scan
     * that failed BEFORE the user
     * clicked the Scan button.
     */
    if (
        normalizedStatus ===
        "error"
    ) {

        const [precheckRows] =
            await db.promise().query(
                `
                SELECT
                    submission_id

                FROM plagiarism_submissions

                WHERE
                    copyleaks_precheck_scan_id = ?

                LIMIT 1
                `,
                [
                    scanId
                ]
            );


        if (
            precheckRows.length
        ) {

            await db.promise().query(
                `
                UPDATE plagiarism_submissions

                SET
                    status = 'error',
                    copyleaks_precheck_scan_id = NULL,
                    copyleaks_word_count = NULL,
                    copyleaks_required_credits = NULL,
                    copyleaks_price_check_started_at = NULL,
                    copyleaks_price_checked_at = NULL

                WHERE submission_id = ?
                `,
                [
                    precheckRows[0]
                        .submission_id
                ]
            );


            console.error(
                "COPYLEAKS PRICE CHECK FAILED:",
                req.body
            );


            return res.status(200).json({
                success:
                    true
            });

        }

    }


    console.warn(
        "COPYLEAKS SCAN ID NOT FOUND:",
        scanId
    );


    return res.status(404).json({
        success:
            false,

        message:
            "Scan ID not found."
    });

}

    const currentScan = existingScans[0];

    const [latestScanRows] = await db.promise().query(
      `
        SELECT id

        FROM copyleaks_scans

        WHERE submission_id = ?

        ORDER BY id DESC

        LIMIT 1
        `,
      [currentScan.submission_id],
    );

    const isLatestSubmissionScan =
      latestScanRows.length > 0 &&
      Number(latestScanRows[0].id) === Number(currentScan.id);
    // ==========================================
    // COMPLETED
    // ==========================================

    if (normalizedStatus === "completed") {
console.log(
    "COPYLEAKS PDF REPORT ENABLED:",
    req.body
        ?.scannedDocument
        ?.enabled
        ?.pdfReport
);

const pdfGenerationAlert =
    Array.isArray(
        req.body
            ?.notifications
            ?.alerts
    )
        ? req.body.notifications.alerts.find(
            (alert) =>
                String(
                    alert?.code || ""
                )
                    .trim()
                    .toLowerCase() ===
                "pdf-generation-failed"
        )
        : null;

console.log(
    "COPYLEAKS PDF GENERATION ALERT:",
    pdfGenerationAlert
);
  // ==========================================
  // PLAGIARISM SCORE
  // ==========================================

  const score =
    req.body
      ?.results
      ?.score
      ?.aggregatedScore;


  // ==========================================
  // AI DETECTION RESULT
  // ==========================================

  const alerts =
    Array.isArray(
      req.body
        ?.notifications
        ?.alerts
    )
      ? req.body.notifications.alerts
      : [];


  const aiAlert =
    alerts.find(
      (alert) =>
        String(
          alert?.code || ""
        )
          .trim()
          .toLowerCase() ===
        "suspected-ai-text"
    );


// ==========================================
// AI DETECTION STATUS
// ==========================================

const aiFailureCodes =
    new Set([
        "ai-detection-failed",
        "ai-detection-lang-not-supported",
        "ai-detection-text-too-short",
        "file-type-not-supported"
    ]);


const aiFailureAlert =
    alerts.find(
        (alert) =>
            aiFailureCodes.has(
                String(
                    alert?.code || ""
                )
                    .trim()
                    .toLowerCase()
            )
    );


let aiScore =
    aiFailureAlert
        ? null
        : 0;


let aiDetectionJson =
    aiFailureAlert
        ? JSON.stringify({
            status:
                "unavailable",

            code:
                aiFailureAlert.code,

            message:
                aiFailureAlert.message || null
        })
        : null;


  if (
    aiAlert &&
    aiAlert.additionalData
  ) {

    try {

      const aiData =
        typeof aiAlert.additionalData ===
        "string"
          ? JSON.parse(
              aiAlert.additionalData
            )
          : aiAlert.additionalData;


const rawAiFraction =
    aiData
        ?.summary
        ?.ai ??
    aiData
        ?.summary
        ?.Ai ??
    null;


const aiFraction =
    rawAiFraction !== null
        ? Number(
            rawAiFraction
        )
        : NaN;


      if (
        Number.isFinite(
          aiFraction
        )
      ) {

        aiScore =
          Math.round(
            Math.max(
              0,
              Math.min(
                1,
                aiFraction
              )
            ) *
            10000
          ) /
          100;

      }

      else {

        aiScore =
          null;

      }


      aiDetectionJson =
        JSON.stringify(
          aiData
        );

    }

    catch (
      aiParseError
    ) {

      console.error(
        "COPYLEAKS AI RESULT PARSE ERROR:",
        aiParseError
      );


      aiScore =
        null;


      aiDetectionJson =
        JSON.stringify({
          raw:
            aiAlert.additionalData
        });

    }

  }


  // ==========================================
  // STORE FULL COMPLETED WEBHOOK
  // ==========================================

  const resultJson =
    JSON.stringify(
      req.body
    );


  console.log(
    "COPYLEAKS COMPLETED"
  );


  console.log(
    "SIMILARITY SCORE:",
    score
  );


  console.log(
    "AI DETECTION SCORE:",
    aiScore
  );

    await db.promise().query(
  `
      UPDATE copyleaks_scans

      SET
          status = ?,
          similarity_score = ?,
          ai_score = ?,
          ai_detection_json = ?,
          result_json = ?,
          error_message = NULL,
          completed_at = NOW()

      WHERE scan_id = ?
      `,
  [
    "completed",

    score ?? null,

    aiScore,

    aiDetectionJson,

    resultJson,

    scanId
  ],
);

      if (isLatestSubmissionScan) {
        await db.promise().query(
          `
        UPDATE plagiarism_submissions

        SET status = 'completed'

        WHERE submission_id = ?
        `,
          [currentScan.submission_id],
        );
      }

      // ==========================================
      // AUTOMATICALLY PREPARE DETAILED REPORT
      // ==========================================

   // ==========================================
// AUTOMATICALLY PREPARE DETAILED REPORT
// DELAY TO ALLOW PDF GENERATION
// ==========================================

setTimeout(
    async () => {

        try {

            console.log(
                "COPYLEAKS: Starting delayed detailed export..."
            );


            await startDetailedCopyleaksExport({

                id:
                    existingScans[0].id,

                scan_id:
                    scanId,

                result_json:
                    resultJson,

                export_id:
                    existingScans[0]
                        .export_id,

                export_status:
                    existingScans[0]
                        .export_status

            });


        }
        catch (
            exportError
        ) {

            /*
             * The plagiarism and AI results
             * are already saved.
             *
             * A report-export failure must
             * not change the scan itself
             * back to error.
             */

            console.error(
                "AUTOMATIC COPYLEAKS EXPORT ERROR:",
                exportError
            );

        }

    },

    30000
);
      console.log("COPYLEAKS DATABASE UPDATED");
    }

    // ==========================================
    // ERROR
    // ==========================================
    else if (normalizedStatus === "error") {
      console.error("COPYLEAKS SCAN ERROR:", req.body);

      const errorJson = JSON.stringify(req.body);

      await db.promise().query(
        `
                    UPDATE copyleaks_scans

                    SET
                        status = ?,
                        error_message = ?,
                        result_json = ?

                    WHERE scan_id = ?
                    `,
        ["error", errorJson, errorJson, scanId],
      );
      if (isLatestSubmissionScan) {
        await db.promise().query(
          `
        UPDATE plagiarism_submissions

        SET status = 'error'

        WHERE submission_id = ?
        `,
          [currentScan.submission_id],
        );
      }

      console.log("COPYLEAKS ERROR SAVED");
    }

    // ==========================================
    // OTHER STATUS
    // ==========================================
    else {
      console.log("COPYLEAKS INTERMEDIATE STATUS:", normalizedStatus);

      /*
       * Never overwrite a final state
       * with an intermediate Copyleaks state.
       */

      if (
        existingScans[0].status !== "completed" &&
        existingScans[0].status !== "error"
      ) {
        await db.promise().query(
          `
            UPDATE copyleaks_scans

            SET status = 'scanning'

            WHERE scan_id = ?
            `,
          [scanId],
        );
      }
    }

    // ==========================================
    // ACKNOWLEDGE ONLY AFTER DATABASE SUCCESS
    // ==========================================

    return res.status(200).json({
      success: true,
    });
  } catch (error) {
    console.error("COPYLEAKS WEBHOOK ERROR:", error);

    /*
     * 500 allows Copyleaks to retry
     * the webhook.
     */

    return res.status(500).json({
      success: false,
    });
  }
});

app.options("/api/copyleaks/hosted/config/:recordId/:token", hostedReportCors);

app.options("/api/copyleaks/hosted/:recordId/completed", hostedReportCors);

app.options("/api/copyleaks/hosted/:recordId/crawled", hostedReportCors);

app.options(
  "/api/copyleaks/hosted/:recordId/result/:resultId",
  hostedReportCors,
);
app.options(
  "/api/copyleaks/hosted/:recordId/pdf",
  hostedReportCors
);
app.get(
  "/api/copyleaks/hosted/config/:recordId/:token",
  hostedReportCors,
  async (req, res) => {
    try {
      const recordId = parseInt(req.params.recordId, 10);

      const token = req.params.token;

      const [rows] = await db.promise().query(
        `
                    SELECT
                        id,
                        export_status,
                        report_access_token

                    FROM copyleaks_scans

                    WHERE id = ?

                    LIMIT 1
                    `,
        [recordId],
      );

      if (!rows.length) {
        return res.sendStatus(404);
      }

      const scan = rows[0];

      if (!safeTokenEqual(token, scan.report_access_token)) {
        return res.sendStatus(403);
      }

      if (scan.export_status !== "completed") {
        return res.status(409).json({
          message: "Report is not ready.",
        });
      }

      const baseUrl = String(process.env.COPYLEAKS_WEBHOOK_BASE).replace(
        /\/+$/,
        "",
      );

      return res.json({
        input: {
          requestParams: {
            headers: {
              "X-TheSync-Report-Token": scan.report_access_token,
            },
          },

          crawledVersion: `${baseUrl}/api/copyleaks/hosted/${recordId}/crawled`,

          completedWebhook: `${baseUrl}/api/copyleaks/hosted/${recordId}/completed`,

          result: `${baseUrl}/api/copyleaks/hosted/${recordId}/result/{RESULT_ID}`,
            pdf:
    `${baseUrl}/api/copyleaks/hosted/${recordId}/pdf`
        },
      });
    } catch (error) {
      console.error("HOSTED REPORT CONFIG ERROR:", error);

      return res.sendStatus(500);
    }
  },
);
app.get(
  "/api/copyleaks/hosted/:recordId/pdf",

  hostedReportCors,

  verifyHostedReportToken,

  async (
    req,
    res
  ) => {

    try {

      const [rows] =
        await db.promise().query(
          `
          SELECT
              pdf_report_status,
              pdf_report_file_name

          FROM copyleaks_scans

          WHERE id = ?

          LIMIT 1
          `,
          [
            req.params.recordId
          ]
        );


      if (
        !rows.length ||
        rows[0].pdf_report_status !==
          "completed" ||
        !rows[0].pdf_report_file_name
      ) {

        return res.sendStatus(
          404
        );

      }


      const pdfPath =
        path.join(
          __dirname,
          "uploads",
          "copyleaks-reports",
          path.basename(
            rows[0]
              .pdf_report_file_name
          )
        );


      if (
        !fs.existsSync(
          pdfPath
        )
      ) {

        return res.sendStatus(
          404
        );

      }


      res.setHeader(
        "Content-Type",
        "application/pdf"
      );


      return res.sendFile(
        pdfPath
      );

    }

    catch (
      error
    ) {

      console.error(
        "HOSTED PDF REPORT ERROR:",
        error
      );


      return res.sendStatus(
        500
      );

    }

  }
);
app.get(
  "/api/copyleaks/hosted/:recordId/completed",

  hostedReportCors,

  verifyHostedReportToken,

  async (req, res) => {
    try {
      const [rows] = await db.promise().query(
        `
                    SELECT result_json

                    FROM copyleaks_scans

                    WHERE id = ?

                    LIMIT 1
                    `,
        [req.params.recordId],
      );

      if (!rows.length || !rows[0].result_json) {
        return res.sendStatus(404);
      }

      return res.json(JSON.parse(rows[0].result_json));
    } catch (error) {
      console.error("HOSTED COMPLETED DATA ERROR:", error);

      return res.sendStatus(500);
    }
  },
);

app.get(
  "/api/copyleaks/hosted/:recordId/crawled",

  hostedReportCors,

  verifyHostedReportToken,

  async (req, res) => {
    try {
      const [rows] = await db.promise().query(
        `
                    SELECT
                        crawled_version_json

                    FROM copyleaks_scans

                    WHERE id = ?

                    LIMIT 1
                    `,
        [req.params.recordId],
      );

      if (!rows.length || !rows[0].crawled_version_json) {
        return res.sendStatus(404);
      }

      return res.json(JSON.parse(rows[0].crawled_version_json));
    } catch (error) {
      console.error("HOSTED CRAWLED DATA ERROR:", error);

      return res.sendStatus(500);
    }
  },
);

app.get(
  "/api/copyleaks/hosted/:recordId/result/:resultId",

  hostedReportCors,

  verifyHostedReportToken,

  async (req, res) => {
    try {
      const [scanRows] = await db.promise().query(
        `
                    SELECT scan_id

                    FROM copyleaks_scans

                    WHERE id = ?

                    LIMIT 1
                    `,
        [req.params.recordId],
      );

      if (!scanRows.length) {
        return res.sendStatus(404);
      }

      const [rows] = await db.promise().query(
        `
                    SELECT result_json

                    FROM copyleaks_scan_results

                    WHERE
                        scan_id = ?
                        AND result_id = ?

                    LIMIT 1
                    `,
        [scanRows[0].scan_id, req.params.resultId],
      );

      if (!rows.length || !rows[0].result_json) {
        return res.sendStatus(404);
      }

      return res.json(JSON.parse(rows[0].result_json));
    } catch (error) {
      console.error("HOSTED RESULT DATA ERROR:", error);

      return res.sendStatus(500);
    }
  },
);
// ==========================================
// DOWNLOAD COPYLEAKS PDF REPORT
// ==========================================

app.get(
  "/copyleaks/pdf-report/:recordId",

  isLoggedIn,

  async (
    req,
    res
  ) => {

    try {

      const recordId =
        parseInt(
          req.params.recordId,
          10
        );


      if (
        !recordId
      ) {

        return res.status(400).json({
          success:
            false,

          message:
            "Invalid Copyleaks report."
        });

      }


      // ======================================
      // GET REPORT
      // ======================================

      const [rows] =
        await db.promise().query(
          `
          SELECT
              id,
              group_id,
              file_name,
              pdf_report_status,
              pdf_report_file_name

          FROM copyleaks_scans

          WHERE id = ?

          LIMIT 1
          `,
          [
            recordId
          ]
        );


      if (
        !rows.length
      ) {

        return res.status(404).json({
          success:
            false,

          message:
            "Copyleaks report not found."
        });

      }


      const scan =
        rows[0];


      // ======================================
      // SECURITY / GROUP ACCESS
      // ======================================

      const allowed =
        await canUserAccessPlagiarismGroup(
          req,
          scan.group_id
        );


      if (
        !allowed
      ) {

        return res.status(403).json({
          success:
            false,

          message:
            "You do not have access to this report."
        });

      }


      // ======================================
      // PDF READY?
      // ======================================

      if (
        scan.pdf_report_status !==
          "completed" ||
        !scan.pdf_report_file_name
      ) {

        return res.status(409).json({
          success:
            false,

          message:
            "The Copyleaks PDF report is not ready."
        });

      }


      // ======================================
      // BUILD SAFE PATH
      // ======================================

      const pdfPath =
        path.join(
          __dirname,
          "uploads",
          "copyleaks-reports",
          path.basename(
            scan.pdf_report_file_name
          )
        );


      if (
        !fs.existsSync(
          pdfPath
        )
      ) {

        return res.status(404).json({
          success:
            false,

          message:
            "The Copyleaks PDF report file is missing."
        });

      }


      // ======================================
      // DOWNLOAD NAME
      // ======================================

      const originalName =
        path.basename(
          scan.file_name ||
            "manuscript",
          path.extname(
            scan.file_name ||
              ""
          )
        );


      const safeName =
        originalName.replace(
          /[^a-zA-Z0-9._-]/g,
          "_"
        );


      return res.download(
        pdfPath,
        `${safeName}-Copyleaks-Report.pdf`
      );

    }

    catch (
      error
    ) {

      console.error(
        "COPYLEAKS PDF DOWNLOAD ERROR:",
        error
      );


      return res.status(500).json({
        success:
          false,

        message:
          "Failed to download the Copyleaks PDF report."
      });

    }

  }
);
app.get("/copyleaks/report-url/:recordId", isLoggedIn, async (req, res) => {
  try {
    const recordId = parseInt(req.params.recordId, 10);

    if (!recordId) {
      return res.status(400).json({
        success: false,

        message: "Invalid plagiarism report.",
      });
    }

    const [rows] = await db.promise().query(
      `
                    SELECT
                        id,
                        group_id,
                        export_status,
                        report_access_token

                    FROM copyleaks_scans

                    WHERE id = ?

                    LIMIT 1
                    `,
      [recordId],
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Plagiarism report not found.",
      });
    }

    const scan = rows[0];

    const allowed = await canUserAccessPlagiarismGroup(req, scan.group_id);

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this plagiarism report.",
      });
    }

    // ==========================================
    // DETAILED EXPORT FAILED
    // ==========================================

    if (scan.export_status === "error") {
      return res.status(500).json({
        success: false,

        reportStatus: "error",

        message: "The detailed Copyleaks report could not be prepared.",
      });
    }

    // ==========================================
    // DETAILED EXPORT STILL PROCESSING
    // ==========================================

    if (scan.export_status !== "completed" || !scan.report_access_token) {
      return res.status(409).json({
        success: false,

        reportStatus: "processing",

        message: "The detailed plagiarism report is still being prepared.",
      });
    }

    const baseUrl = String(process.env.COPYLEAKS_WEBHOOK_BASE).replace(
      /\/+$/,
      "",
    );

    const configUrl =
      `${baseUrl}` +
      `/api/copyleaks/hosted/config/` +
      `${recordId}/` +
      `${scan.report_access_token}`;

    const hostedReportUrl =
      `https://report.sand-box.info/v2.0/preview` +
      `?params=${encodeURIComponent(configUrl)}`;

    return res.json({
      success: true,

      url: hostedReportUrl,
    });
  } catch (error) {
    console.error("COPYLEAKS REPORT URL ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to open plagiarism report.",
    });
  }
});

app.get("/copyleaks/report-info/:recordId", isLoggedIn, async (req, res) => {
  try {
    const recordId = parseInt(req.params.recordId, 10);

    if (!recordId) {
      return res.status(400).json({
        success: false,
        message: "Invalid plagiarism report.",
      });
    }

    const [rows] = await db.promise().query(
      `
                    SELECT

                        cs.id
                            AS plagiarism_record_id,

                        cs.scan_id,

                        cs.group_id,

                        cs.submission_id,

                        cs.file_name,

                        cs.status,

cs.similarity_score,

cs.ai_score,

cs.export_status,

cs.pdf_report_status,

                        cs.created_at,

                        cs.completed_at,

                        g.title
                            AS group_title,

                        CONCAT_WS(
                            ' ',
                            u.first_name,
                            u.last_name
                        )
                            AS scanned_by

                    FROM copyleaks_scans cs

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           cs.group_id

                    LEFT JOIN users u
                        ON u.id =
                           cs.scanned_by

                    WHERE cs.id = ?

                    LIMIT 1
                    `,
      [recordId],
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Plagiarism report not found.",
      });
    }

    const report = rows[0];

    const allowed = await canUserAccessPlagiarismGroup(req, report.group_id);

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this plagiarism report.",
      });
    }

    return res.json({
      success: true,

      report,
    });
  } catch (error) {
    console.error("COPYLEAKS REPORT INFO ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load plagiarism report.",
    });
  }
});
// ==========================================
// COPYLEAKS - CHECK WORDS / CREDIT COST
// ==========================================

app.post(
    "/chairperson/copyleaks/credit-check/:submissionId",

    isLoggedIn,

    async (req, res) => {

        let generatedScanId =
            null;


        try {

            // ======================================
            // AUTH
            // ======================================

            if (
                !req.session.user ||
                req.session.user.role !==
                    "Chairperson"
            ) {

                return res.status(401).json({
                    success:
                        false,

                    message:
                        "Unauthorized."
                });

            }


            const submissionId =
                parseInt(
                    req.params.submissionId,
                    10
                );


            if (!submissionId) {

                return res.status(400).json({
                    success:
                        false,

                    message:
                        "Invalid plagiarism submission."
                });

            }


            // ======================================
            // GET SUBMISSION
            // ======================================

            const [rows] =
                await db.promise().query(
                    `
                    SELECT
                        ps.submission_id,
                        ps.group_id,
                        ps.file_name,
                        ps.stored_file_name,
                        ps.status,

                        ps.copyleaks_precheck_scan_id,
                        ps.copyleaks_word_count,
                        ps.copyleaks_required_credits,
                        ps.copyleaks_price_check_started_at,
                        ps.copyleaks_price_checked_at,

                        g.department

                    FROM plagiarism_submissions ps

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           ps.group_id

                    WHERE
                        ps.submission_id = ?

                    LIMIT 1
                    `,
                    [
                        submissionId
                    ]
                );


            if (!rows.length) {

                return res.status(404).json({
                    success:
                        false,

                    message:
                        "Plagiarism submission not found."
                });

            }


            const submission =
                rows[0];


            const groupId =
                submission.group_id;


            // ======================================
            // ACCESS CONTROL
            // ======================================

            const allowed =
                await verifyChairpersonGroupAccess(
                    req,
                    groupId
                );


            if (!allowed) {

                return res.status(403).json({
                    success:
                        false,

                    message:
                        "You do not have access to this department."
                });

            }


            if (
                ![
                    "waiting",
                    "error"
                ].includes(
                    submission.status
                )
            ) {

                return res.status(409).json({
                    success:
                        false,

                    message:
                        "This manuscript is not available for a new credit check."
                });

            }


            // ======================================
            // CURRENT COPYLEAKS BALANCE
            // ======================================

            const availableCredits =
                await getCopyleaksCreditBalance();


            // ======================================
            // EXISTING VALID PRICE CHECK
            // ======================================

            const checkedAt =
                submission
                    .copyleaks_price_checked_at
                    ? new Date(
                        submission
                            .copyleaks_price_checked_at
                    ).getTime()
                    : 0;


            const priceCheckAge =
                checkedAt
                    ? Date.now() -
                      checkedAt
                    : Infinity;


            /*
             * Copyleaks keeps price-checked
             * scans for 48 hours.
             *
             * Use 47 hours locally so we
             * don't get too close to expiry.
             */
            const priceCheckStillValid =
                submission
                    .copyleaks_precheck_scan_id &&
                submission
                    .copyleaks_word_count !==
                    null &&
                submission
                    .copyleaks_required_credits !==
                    null &&
                priceCheckAge <
                    (
                        47 *
                        60 *
                        60 *
                        1000
                    );


            if (
                priceCheckStillValid
            ) {

                const requiredCredits =
                    Number(
                        submission
                            .copyleaks_required_credits
                    );


                return res.json({

                    success:
                        true,

                    ready:
                        true,

                    totalWords:
                        Number(
                            submission
                                .copyleaks_word_count
                        ),

                    requiredCredits:
                        requiredCredits,

                    availableCredits:
                        availableCredits,

                    balanceAfterScan:
                        Math.max(
                            availableCredits -
                            requiredCredits,
                            0
                        ),

                    sufficientCredits:
                        availableCredits >=
                        requiredCredits

                });

            }


            // ======================================
            // DON'T CREATE DUPLICATE PRICE CHECK
            // ======================================

            const startedAt =
                submission
                    .copyleaks_price_check_started_at
                    ? new Date(
                        submission
                            .copyleaks_price_check_started_at
                    ).getTime()
                    : 0;


            const checkingAge =
                startedAt
                    ? Date.now() -
                      startedAt
                    : Infinity;


            /*
             * If one was started recently,
             * wait for its webhook instead
             * of submitting another copy.
             */
            if (
                submission
                    .copyleaks_precheck_scan_id &&
                submission
                    .copyleaks_required_credits ===
                    null &&
                checkingAge <
                    (
                        10 *
                        60 *
                        1000
                    )
            ) {

                return res.status(202).json({

                    success:
                        true,

                    ready:
                        false,

                    checking:
                        true,

                    availableCredits:
                        availableCredits

                });

            }


            // ======================================
            // FILE
            // ======================================

            const safeStoredFileName =
                path.basename(
                    submission
                        .stored_file_name
                );


            const filePath =
                path.join(
                    __dirname,
                    "uploads",
                    "plagiarism",
                    safeStoredFileName
                );


            if (
                !fs.existsSync(
                    filePath
                )
            ) {

                return res.status(404).json({

                    success:
                        false,

                    message:
                        "The student's plagiarism manuscript file was not found on the server."

                });

            }


            // ======================================
            // PRICE CHECK SCAN ID
            // ======================================

            generatedScanId =
                `ts-g${groupId}` +
                `-s${submissionId}` +
                `-pc-` +
                Date.now()
                    .toString(36);


            // ======================================
            // SAVE BEFORE COPYLEAKS SUBMISSION
            // ======================================

            await db.promise().query(
                `
                UPDATE plagiarism_submissions

                SET
                    status = 'waiting',
                    copyleaks_precheck_scan_id = ?,
                    copyleaks_word_count = NULL,
                    copyleaks_required_credits = NULL,
                    copyleaks_price_check_started_at = NOW(),
                    copyleaks_price_checked_at = NULL

                WHERE submission_id = ?
                `,
                [
                    generatedScanId,
                    submissionId
                ]
            );


            // ======================================
            // COPYLEAKS ACTION 1 = CHECK CREDITS
            // ======================================

            try {

                await submitManuscriptToCopyleaks({

                    filePath:
                        filePath,

                    fileName:
                        submission.file_name,

                    scanId:
                        generatedScanId,

                    groupId:
                        groupId,

                    action:
                        1

                });

            }
  catch (copyleaksError) {

    console.error(
        "COPYLEAKS CREDIT CHECK SUBMISSION ERROR:",
        copyleaksError
    );


    const errorMessage =
        copyleaksError?.message ||
        "Copyleaks credit-check submission could not be confirmed.";


    const definiteFailure =
        copyleaksError?.definiteFailure === true;


    // =====================================================
    // CONFIRMED FAILURE
    // =====================================================

    if (definiteFailure) {

        await db.promise().query(
            `
            UPDATE plagiarism_submissions

            SET
                status = 'error',
                copyleaks_precheck_scan_id = NULL,
                copyleaks_word_count = NULL,
                copyleaks_required_credits = NULL,
                copyleaks_price_check_started_at = NULL,
                copyleaks_price_checked_at = NULL

            WHERE submission_id = ?
            `,
            [
                submissionId
            ]
        );


        return res
            .status(502)
            .json({

                success:
                    false,

                confirmedFailure:
                    true,

                message:
                    errorMessage

            });

    }


    // =====================================================
    // UNCERTAIN SUBMISSION
    // =====================================================

    /*
     * Do NOT clear the precheck scan ID.
     *
     * Copyleaks may already have received the file.
     * The creditschecked/error webhook still needs
     * this scan ID to locate the submission.
     */

    await db.promise().query(
        `
        UPDATE plagiarism_submissions

        SET
            status = 'waiting'

        WHERE submission_id = ?
        `,
        [
            submissionId
        ]
    );


    console.warn(
        "COPYLEAKS CREDIT CHECK STATUS UNCERTAIN - WAITING FOR WEBHOOK:",
        generatedScanId
    );


    return res
        .status(202)
        .json({

            success:
                true,

            ready:
                false,

            checking:
                true,

            pendingConfirmation:
                true,

            scanId:
                generatedScanId,

            availableCredits:
                availableCredits,

            message:
                "Credit-check request sent. Waiting for Copyleaks confirmation."

        });

}


            return res.status(202).json({

                success:
                    true,

                ready:
                    false,

                checking:
                    true,

                availableCredits:
                    availableCredits

            });

        }
        catch (error) {

            console.error(
                "COPYLEAKS CREDIT CHECK ROUTE ERROR:",
                error
            );


            return res.status(500).json({

                success:
                    false,

                message:
                    "Failed to check manuscript credit cost."

            });

        }

    }
);
// ==========================================
// COPYLEAKS - GET CREDIT CHECK RESULT
// ==========================================

app.get(
    "/chairperson/copyleaks/credit-check/:submissionId",

    isLoggedIn,

    async (req, res) => {

        try {

            if (
                !req.session.user ||
                req.session.user.role !==
                    "Chairperson"
            ) {

                return res.status(401).json({
                    success:
                        false,

                    message:
                        "Unauthorized."
                });

            }


            const submissionId =
                parseInt(
                    req.params.submissionId,
                    10
                );


            if (!submissionId) {

                return res.status(400).json({
                    success:
                        false,

                    message:
                        "Invalid plagiarism submission."
                });

            }


            const [rows] =
                await db.promise().query(
                    `
                    SELECT
                        ps.submission_id,
                        ps.group_id,
                        ps.status,

                        ps.copyleaks_precheck_scan_id,
                        ps.copyleaks_word_count,
                        ps.copyleaks_required_credits,
                        ps.copyleaks_price_check_started_at,
                        ps.copyleaks_price_checked_at

                    FROM plagiarism_submissions ps

                    WHERE
                        ps.submission_id = ?

                    LIMIT 1
                    `,
                    [
                        submissionId
                    ]
                );


            if (!rows.length) {

                return res.status(404).json({
                    success:
                        false,

                    message:
                        "Plagiarism submission not found."
                });

            }


            const submission =
                rows[0];


            const allowed =
                await verifyChairpersonGroupAccess(
                    req,
                    submission.group_id
                );


            if (!allowed) {

                return res.status(403).json({
                    success:
                        false,

                    message:
                        "You do not have access to this department."
                });

            }


            const ready =
                submission
                    .copyleaks_word_count !==
                    null &&
                submission
                    .copyleaks_required_credits !==
                    null &&
                Boolean(
                    submission
                        .copyleaks_price_checked_at
                );


            return res.json({

                success:
                    true,

                ready:
                    ready,

                checking:
                    Boolean(
                        submission
                            .copyleaks_precheck_scan_id
                    ) &&
                    !ready,

                totalWords:
                    ready
                        ? Number(
                            submission
                                .copyleaks_word_count
                        )
                        : null,

                requiredCredits:
                    ready
                        ? Number(
                            submission
                                .copyleaks_required_credits
                        )
                        : null,

                status:
                    submission.status

            });

        }
        catch (error) {

            console.error(
                "COPYLEAKS CREDIT INFO ERROR:",
                error
            );


            return res.status(500).json({

                success:
                    false,

                message:
                    "Failed to load Copyleaks credit information."

            });

        }

    }
);
// ==========================================
// COPYLEAKS - START PRICE-CHECKED SCAN
// ==========================================

app.post(
    "/chairperson/copyleaks/scan/:submissionId",

    isLoggedIn,

    async (req, res) => {

        let plagiarismRecordId =
            null;

        let scanId =
            null;


        try {

            // ======================================
            // AUTH
            // ======================================

            if (
                !req.session.user ||
                req.session.user.role !==
                    "Chairperson"
            ) {

                return res.status(401).json({
                    success:
                        false,

                    message:
                        "Unauthorized."
                });

            }


            const chairpersonId =
                req.session.user.id;


            const submissionId =
                parseInt(
                    req.params.submissionId,
                    10
                );


            if (!submissionId) {

                return res.status(400).json({
                    success:
                        false,

                    message:
                        "Invalid plagiarism submission."
                });

            }


            // ======================================
            // GET SUBMISSION + PRICE CHECK
            // ======================================

            const [rows] =
                await db.promise().query(
                    `
                    SELECT
                        ps.submission_id,
                        ps.group_id,
                        ps.file_name,
                        ps.status,

                        ps.copyleaks_precheck_scan_id,
                        ps.copyleaks_word_count,
                        ps.copyleaks_required_credits,
                        ps.copyleaks_price_checked_at,

                        g.department

                    FROM plagiarism_submissions ps

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           ps.group_id

                    WHERE
                        ps.submission_id = ?

                    LIMIT 1
                    `,
                    [
                        submissionId
                    ]
                );


            if (!rows.length) {

                return res.status(404).json({
                    success:
                        false,

                    message:
                        "Plagiarism submission not found."
                });

            }


            const submission =
                rows[0];


            const groupId =
                submission.group_id;


            if (
                ![
                    "waiting",
                    "error"
                ].includes(
                    submission.status
                )
            ) {

                return res.status(409).json({

                    success:
                        false,

                    message:
                        submission.status ===
                        "scanning"
                            ? "This manuscript is already being scanned."
                            : "This manuscript has already been scanned."

                });

            }


            // ======================================
            // ACCESS
            // ======================================

            const allowed =
                await verifyChairpersonGroupAccess(
                    req,
                    groupId
                );


            if (!allowed) {

                return res.status(403).json({
                    success:
                        false,

                    message:
                        "You do not have access to this department."
                });

            }


            // ======================================
            // REQUIRE PRICE CHECK
            // ======================================

            if (
                !submission
                    .copyleaks_precheck_scan_id ||
                submission
                    .copyleaks_required_credits ===
                    null ||
                !submission
                    .copyleaks_price_checked_at
            ) {

                return res.status(409).json({

                    success:
                        false,

                    message:
                        "Copyleaks is still calculating the manuscript credit cost."

                });

            }


            // ======================================
            // CHECK EXPIRY
            // ======================================

            const checkedAt =
                new Date(
                    submission
                        .copyleaks_price_checked_at
                ).getTime();


            const priceCheckAge =
                Date.now() -
                checkedAt;


            if (
                priceCheckAge >=
                (
                    47 *
                    60 *
                    60 *
                    1000
                )
            ) {

                await db.promise().query(
                    `
                    UPDATE plagiarism_submissions

                    SET
                        copyleaks_precheck_scan_id = NULL,
                        copyleaks_word_count = NULL,
                        copyleaks_required_credits = NULL,
                        copyleaks_price_check_started_at = NULL,
                        copyleaks_price_checked_at = NULL

                    WHERE submission_id = ?
                    `,
                    [
                        submissionId
                    ]
                );


                return res.status(409).json({

                    success:
                        false,

                    message:
                        "The Copyleaks credit check has expired. Refresh the page to calculate it again."

                });

            }


            // ======================================
            // CURRENT BALANCE
            // ======================================

            const availableCredits =
                await getCopyleaksCreditBalance();


            const requiredCredits =
                Number(
                    submission
                        .copyleaks_required_credits
                );


            if (
                availableCredits <
                requiredCredits
            ) {

                return res.status(409).json({

                    success:
                        false,

                    insufficientCredits:
                        true,

                    availableCredits:
                        availableCredits,

                    requiredCredits:
                        requiredCredits,

                    message:
                        `Insufficient Copyleaks credits. ` +
                        `This manuscript requires ` +
                        `${requiredCredits} credits, ` +
                        `but only ${availableCredits} ` +
                        `credits are available.`

                });

            }


            // ======================================
            // DUPLICATE PROTECTION
            // ======================================

            const [existingScans] =
                await db.promise().query(
                    `
                    SELECT
                        id,
                        status

                    FROM copyleaks_scans

                    WHERE
                        submission_id = ?

                        AND status IN (
                            'submitted',
                            'scanning',
                            'completed'
                        )

                    LIMIT 1
                    `,
                    [
                        submissionId
                    ]
                );


            if (
                existingScans.length
            ) {

                return res.status(409).json({

                    success:
                        false,

                    message:
                        "This manuscript has already been submitted for plagiarism scanning."

                });

            }


            // ======================================
            // USE SAME PRICE-CHECKED SCAN ID
            // ======================================

            scanId =
                submission
                    .copyleaks_precheck_scan_id;


            // ======================================
            // CREATE HISTORY RECORD
            // ======================================

            const [insertResult] =
                await db.promise().query(
                    `
                    INSERT INTO copyleaks_scans
                    (
                        submission_id,
                        scan_id,
                        group_id,
                        file_name,
                        scanned_by,
                        status
                    )

                    VALUES (?, ?, ?, ?, ?, ?)
                    `,
                    [
                        submissionId,

                        scanId,

                        groupId,

                        submission.file_name,

                        chairpersonId,

                        "scanning"
                    ]
                );


            plagiarismRecordId =
                insertResult.insertId;


            await db.promise().query(
                `
                UPDATE plagiarism_submissions

                SET status = 'scanning'

                WHERE submission_id = ?
                `,
                [
                    submissionId
                ]
            );


            // ======================================
            // START SAME COPYLEAKS PRICE-CHECKED SCAN
            // ======================================

            try {

                await startCopyleaksPriceCheckedScan(
                    scanId
                );

            }
            catch (copyleaksError) {

    console.error(
        "COPYLEAKS START API ERROR:",
        copyleaksError
    );

    const errorMessage =
        copyleaksError?.message ||
        "Copyleaks scan start could not be confirmed.";

    const definiteFailure =
        copyleaksError?.definiteFailure === true;


    // =====================================================
    // CONFIRMED COPYLEAKS REJECTION
    // =====================================================

    if (definiteFailure) {

        await db.promise().query(
            `
            UPDATE copyleaks_scans

            SET
                status = 'error',
                error_message = ?

            WHERE id = ?
            `,
            [
                errorMessage,
                plagiarismRecordId
            ]
        );


        await db.promise().query(
            `
            UPDATE plagiarism_submissions

            SET
                status = 'error',
                copyleaks_precheck_scan_id = NULL,
                copyleaks_word_count = NULL,
                copyleaks_required_credits = NULL,
                copyleaks_price_check_started_at = NULL,
                copyleaks_price_checked_at = NULL

            WHERE submission_id = ?
            `,
            [
                submissionId
            ]
        );


        return res
            .status(502)
            .json({

                success:
                    false,

                confirmedFailure:
                    true,

                message:
                    errorMessage

            });

    }


    // =====================================================
    // UNCERTAIN START
    //
    // DO NOT MARK ERROR.
    //
    // Copyleaks may already have accepted the scan.
    // Wait for the webhook to determine the final result.
    // =====================================================

    await db.promise().query(
        `
        UPDATE copyleaks_scans

        SET
            status = 'scanning',
            error_message = NULL

        WHERE id = ?
        `,
        [
            plagiarismRecordId
        ]
    );


    await db.promise().query(
        `
        UPDATE plagiarism_submissions

        SET status = 'scanning'

        WHERE submission_id = ?
        `,
        [
            submissionId
        ]
    );


    console.warn(
        "COPYLEAKS START STATUS UNCERTAIN - WAITING FOR WEBHOOK:",
        scanId
    );


    return res
        .status(202)
        .json({

            success:
                true,

            pendingConfirmation:
                true,

            scanId:
                scanId,

            plagiarismRecordId:
                plagiarismRecordId,

            submissionId:
                submissionId,

            message:
                "The scan request was sent. Waiting for confirmation from Copyleaks."

        });

}


            return res.status(202).json({

                success:
                    true,

                message:
                    "Plagiarism scan started.",

                scanId:
                    scanId,

                plagiarismRecordId:
                    plagiarismRecordId,

                submissionId:
                    submissionId,

                totalWords:
                    Number(
                        submission
                            .copyleaks_word_count
                    ),

                requiredCredits:
                    requiredCredits,

                availableCredits:
                    availableCredits,

                balanceAfterScan:
                    Math.max(
                        availableCredits -
                        requiredCredits,
                        0
                    )

            });

        }
        catch (error) {

            console.error(
                "COPYLEAKS SCAN ROUTE ERROR:",
                error
            );


            return res.status(500).json({

                success:
                    false,

                message:
                    "Failed to start plagiarism scan."

            });

        }

    }
);

// ==========================================
// CHAIRPERSON - CURRENT PLAGIARISM SUBMISSION
// ==========================================

app.get(
  "/chairperson/plagiarism/submission/:groupId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const groupId = parseInt(req.params.groupId, 10);

      if (!groupId) {
        return res.status(400).json({
          success: false,
          message: "Invalid group.",
        });
      }

      const allowed = await verifyChairpersonGroupAccess(req, groupId);

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this department.",
        });
      }

      const [groupRows] = await db.promise().query(
        `
                    SELECT
                        title
                    FROM \`groups\`
                    WHERE group_id = ?
                    LIMIT 1
                    `,
        [groupId],
      );

      if (!groupRows.length) {
        return res.status(404).json({
          success: false,
          message: "Group not found.",
        });
      }

      const [submissions] = await db.promise().query(
        `
                    SELECT
                        submission_id,
                        group_id,
                        file_name,
                        stored_file_name,
                        status,
                        uploaded_at

                    FROM plagiarism_submissions

                    WHERE group_id = ?

                    ORDER BY
                        uploaded_at DESC,
                        submission_id DESC

                    LIMIT 1
                    `,
        [groupId],
      );

      return res.json({
        success: true,

        group_title: groupRows[0].title,

        submission: submissions.length ? submissions[0] : null,
      });
    } catch (error) {
      console.error("CHAIRPERSON PLAGIARISM SUBMISSION ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load plagiarism submission.",
      });
    }
  },
);

app.get(
  "/chairperson/plagiarism/submission/view/:submissionId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.sendStatus(401);
      }

      const submissionId = parseInt(req.params.submissionId, 10);

      const [rows] = await db.promise().query(
        `
                    SELECT
                        submission_id,
                        group_id,
                        stored_file_name

                    FROM plagiarism_submissions

                    WHERE submission_id = ?

                    LIMIT 1
                    `,
        [submissionId],
      );

      if (!rows.length) {
        return res.sendStatus(404);
      }

      const submission = rows[0];

      const allowed = await verifyChairpersonGroupAccess(
        req,
        submission.group_id,
      );

      if (!allowed) {
        return res.sendStatus(403);
      }

      const safeFileName = path.basename(submission.stored_file_name);

      const filePath = path.join(
        __dirname,
        "uploads",
        "plagiarism",
        safeFileName,
      );

      if (!fs.existsSync(filePath)) {
        return res.sendStatus(404);
      }

      return res.sendFile(filePath);
    } catch (error) {
      console.error("VIEW PLAGIARISM SUBMISSION ERROR:", error);

      return res.sendStatus(500);
    }
  },
);

// ==========================================
// COPYLEAKS - PLAGIARISM HISTORY
// ==========================================

app.get(
  "/chairperson/copyleaks/history/:groupId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const groupId = parseInt(req.params.groupId, 10);

      if (!groupId) {
        return res.status(400).json({
          success: false,
          message: "Invalid group.",
        });
      }
      const allowed = await verifyChairpersonGroupAccess(req, groupId);

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this department.",
        });
      }

      const [scans] = await db.promise().query(
        `
        SELECT

            cs.id
                AS plagiarism_record_id,

            cs.scan_id,
            cs.file_name,
cs.status,
cs.similarity_score,
cs.ai_score,
cs.export_status,
cs.pdf_report_status,
cs.created_at,
cs.completed_at,

            CONCAT_WS(
                ' ',
                u.first_name,
                u.last_name
            )
                AS scanned_by

        FROM copyleaks_scans cs

        LEFT JOIN users u
            ON u.id = cs.scanned_by

        WHERE cs.group_id = ?

        ORDER BY
            cs.created_at DESC
        `,
        [groupId],
      );

      return res.json({
        success: true,
        scans: scans,
      });
    } catch (error) {
      console.error("COPYLEAKS HISTORY ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load plagiarism history.",
      });
    }
  },
);

// ==========================================
// COPYLEAKS - ONE PLAGIARISM RECORD
// ==========================================

app.get(
  "/chairperson/copyleaks/report/:recordId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const recordId = parseInt(req.params.recordId, 10);

      const groupId = parseInt(req.query.groupId, 10);

      if (!recordId || !groupId) {
        return res.status(400).json({
          success: false,
          message: "Invalid plagiarism report.",
        });
      }
      const allowed = await verifyChairpersonGroupAccess(req, groupId);

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this department.",
        });
      }

      const [rows] = await db.promise().query(
        `
                    SELECT

                        cs.id
                            AS plagiarism_record_id,

                        cs.scan_id,

                        cs.group_id,

                        cs.submission_id,

                        cs.file_name,

                        cs.status,

                        cs.similarity_score,
cs.ai_score,

cs.pdf_report_status,
                        cs.created_at,

                        cs.completed_at,

                        g.title
                            AS group_title,

                        CONCAT_WS(
                            ' ',
                            u.first_name,
                            u.last_name
                        )
                            AS scanned_by

                    FROM copyleaks_scans cs

                    INNER JOIN \`groups\` g
                        ON g.group_id = cs.group_id

                    LEFT JOIN users u
                        ON u.id = cs.scanned_by

                    WHERE
                        cs.id = ?
                        AND cs.group_id = ?

                    LIMIT 1
                    `,
        [recordId, groupId],
      );

      if (!rows || rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Plagiarism report not found.",
        });
      }

      return res.json({
        success: true,
        report: rows[0],
      });
    } catch (error) {
      console.error("COPYLEAKS REPORT INFO ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load plagiarism report.",
      });
    }
  },
);

// ==========================================
// COPYLEAKS - PREPARE FULL REPORT
// ==========================================

app.post(
  "/chairperson/copyleaks/prepare-report/:recordId",
  isLoggedIn,
  async (req, res) => {
    try {
      // ==========================================
      // AUTH
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Chairperson") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const recordId = parseInt(req.params.recordId, 10);

      const groupId = parseInt(req.body.groupId, 10);

      if (!recordId || !groupId) {
        return res.status(400).json({
          success: false,
          message: "Invalid plagiarism report.",
        });
      }

      const allowed = await verifyChairpersonGroupAccess(req, groupId);

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this department.",
        });
      }
      // ==========================================
      // GET SCAN
      // ==========================================

      const [rows] = await db.promise().query(
        `
 SELECT
    id,
    scan_id,
    group_id,
    status,
    result_json,
    export_id,
    export_status,
    pdf_report_status,
    pdf_report_file_name

                    FROM copyleaks_scans

                    WHERE
                        id = ?
                        AND group_id = ?

                    LIMIT 1
                    `,
        [recordId, groupId],
      );

      if (!rows.length) {
        return res.status(404).json({
          success: false,
          message: "Plagiarism scan not found.",
        });
      }

      const scan = rows[0];

      // ==========================================
      // SCAN MUST BE COMPLETED
      // ==========================================

      if (scan.status !== "completed") {
        return res.status(409).json({
          success: false,

          ready: false,

          message: "The plagiarism scan is still processing.",
        });
      }

// ==========================================
// CHECK PDF STATUS
// ==========================================

const pdfReady =
    scan.pdf_report_status === "completed" &&
    Boolean(
        scan.pdf_report_file_name
    );


// ==========================================
// EVERYTHING IS READY
// ==========================================

if (
    scan.export_status === "completed" &&
    pdfReady
) {

    return res.json({
        success: true,
        ready: true,
        exportId: scan.export_id,
        pdfReady: true
    });

}


// ==========================================
// FULL DETAILED EXPORT STILL RUNNING
// ==========================================

if (
    scan.export_status === "processing"
) {

    return res.status(202).json({
        success: true,
        ready: false,
        exportId: scan.export_id,
        message:
            "The detailed plagiarism report is still being prepared."
    });

}


// ==========================================
// HOSTED REPORT IS READY,
// PDF IS STILL AUTOMATICALLY PROCESSING
// ==========================================

if (
    scan.export_status === "completed" &&
    scan.pdf_report_status !== "error" &&
    !pdfReady
) {

    return res.status(202).json({
        success: true,
        ready: false,
        exportId: scan.export_id,
        message:
            "The PDF report is still being prepared."
    });

}


// ==========================================
// PDF-ONLY MANUAL RETRY
// ==========================================

if (
    scan.export_status === "completed" &&
    scan.pdf_report_status === "error"
) {

    const exportId =
        `exp-${recordId}-manual-${Date.now().toString(36)}`;


    await db.promise().query(
        `
        UPDATE copyleaks_scans

        SET
            export_id = ?,
            pdf_report_status = 'processing',
            pdf_report_file_name = NULL

        WHERE id = ?
        `,
        [
            exportId,
            recordId
        ]
    );


    try {

        await exportCopyleaksPdfOnly({

            scanId:
                scan.scan_id,

            exportId:
                exportId

        });

    }
    catch (exportError) {

        await db.promise().query(
            `
            UPDATE copyleaks_scans

            SET
                pdf_report_status = 'error'

            WHERE id = ?
            `,
            [
                recordId
            ]
        );


        throw exportError;

    }


    return res.status(202).json({
        success: true,
        ready: false,
        exportId:
            exportId,
        pdfOnly:
            true,
        message:
            "Copyleaks PDF report retry started."
    });

}


// ==========================================
// FULL DETAILED EXPORT FAILED
// RETRY EVERYTHING
// ==========================================

let completedData;

try {

    completedData =
        JSON.parse(
            scan.result_json ||
            "{}"
        );

}
catch {

    return res.status(500).json({
        success: false,
        message:
            "Stored Copyleaks result is invalid."
    });

}


const resultCollections = [

    completedData?.results?.internet,

    completedData?.results?.database,

    completedData?.results?.batch,

    completedData?.results?.repositories

];


const resultIds = [

    ...new Set(

        resultCollections

            .filter(
                Array.isArray
            )

            .flat()

            .map(
                (result) =>
                    result?.id
            )

            .filter(
                (id) =>
                    id !== null &&
                    id !== undefined
            )

            .map(
                (id) =>
                    String(id)
            )

    )

];


const exportId =
    `exp-${recordId}-${Date.now().toString(36)}`;


await db.promise().query(
    `
    UPDATE copyleaks_scans

    SET
        export_id = ?,
        export_status = 'processing',
        pdf_report_status = 'processing',
        pdf_report_file_name = NULL,
        crawled_version_json = NULL,
        export_completed_json = NULL,
        report_access_token = NULL

    WHERE id = ?
    `,
    [
        exportId,
        recordId
    ]
);


try {

    await exportCopyleaksDetailedResults({

        scanId:
            scan.scan_id,

        exportId:
            exportId,

        resultIds:
            resultIds

    });

}
catch (exportError) {

    await db.promise().query(
        `
        UPDATE copyleaks_scans

        SET
            export_status = 'error',
            pdf_report_status = 'error'

        WHERE id = ?
        `,
        [
            recordId
        ]
    );


    throw exportError;

}

      return res.status(202).json({
        success: true,
        ready: false,
        exportId: exportId,
        message: "Copyleaks detailed report export started.",
      });
    } catch (error) {
      console.error("COPYLEAKS PREPARE REPORT ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to prepare Copyleaks report.",
      });
    }
  },
);

// ==========================================
// COPYLEAKS EXPORT - CRAWLED VERSION
// ==========================================

app.post(
  "/api/copyleaks/export/:scanId/:exportId/crawled",
  async (req, res) => {
    try {
      if (req.query.token !== process.env.COPYLEAKS_EXPORT_SECRET) {
        return res.status(401).json({
          success: false,
        });
      }

      const { scanId, exportId } = req.params;

      console.log("COPYLEAKS CRAWLED VERSION RECEIVED");

      await db.promise().query(
        `
                UPDATE copyleaks_scans

                SET
                    crawled_version_json = ?

                WHERE
                    scan_id = ?
                    AND export_id = ?
                `,
        [JSON.stringify(req.body), scanId, exportId],
      );

      return res.status(200).json({
        success: true,
      });
    } catch (error) {
      console.error("COPYLEAKS CRAWLED VERSION ERROR:", error);

      return res.status(500).json({
        success: false,
      });
    }
  },
);

// ==========================================
// COPYLEAKS EXPORT - RESULT
// ==========================================

app.post(
  "/api/copyleaks/export/:scanId/:exportId/result/:resultId",
  async (req, res) => {
    try {
      if (req.query.token !== process.env.COPYLEAKS_EXPORT_SECRET) {
        return res.status(401).json({
          success: false,
        });
      }

      const { scanId, resultId } = req.params;

      console.log("COPYLEAKS RESULT RECEIVED:", resultId);

      await db.promise().query(
        `
                INSERT INTO copyleaks_scan_results (
                    scan_id,
                    result_id,
                    result_json
                )

                VALUES (?, ?, ?)

                ON DUPLICATE KEY UPDATE
                    result_json =
                        VALUES(result_json)
                `,
        [scanId, resultId, JSON.stringify(req.body)],
      );

      return res.status(200).json({
        success: true,
      });
    } catch (error) {
      console.error("COPYLEAKS RESULT EXPORT ERROR:", error);

      return res.status(500).json({
        success: false,
      });
    }
  },
);
// ==========================================
// COPYLEAKS EXPORT - PDF REPORT
// ==========================================

app.post(
  "/api/copyleaks/export/:scanId/:exportId/pdf",

  express.raw({
    type: [
      "application/pdf",
      "application/octet-stream"
    ],

    limit:
      "100mb"
  }),

  async (
    req,
    res
  ) => {

    try {

      // ======================================
      // VERIFY EXPORT SECRET
      // ======================================

      if (
        req.query.token !==
        process.env
          .COPYLEAKS_EXPORT_SECRET
      ) {

        return res.sendStatus(
          401
        );

      }


      // ======================================
      // VERIFY PDF BODY
      // ======================================

      if (
        !Buffer.isBuffer(
          req.body
        ) ||
        req.body.length === 0
      ) {

        console.error(
          "COPYLEAKS PDF BODY IS EMPTY"
        );


        return res
          .status(400)
          .send(
            "Missing PDF report."
          );

      }


      const scanId =
        String(
          req.params.scanId || ""
        );


      const exportId =
        String(
          req.params.exportId || ""
        );


      // ======================================
      // REPORT DIRECTORY
      // ======================================

      const reportDirectory =
        path.join(
          __dirname,
          "uploads",
          "copyleaks-reports"
        );


      if (
        !fs.existsSync(
          reportDirectory
        )
      ) {

        fs.mkdirSync(
          reportDirectory,
          {
            recursive: true
          }
        );

      }


      // ======================================
      // SAFE FILE NAME
      // ======================================

      const safeScanId =
        scanId.replace(
          /[^a-zA-Z0-9._-]/g,
          "_"
        );


      const safeExportId =
        exportId.replace(
          /[^a-zA-Z0-9._-]/g,
          "_"
        );


      const pdfFileName =
        `${safeScanId}-${safeExportId}.pdf`;


      const pdfPath =
        path.join(
          reportDirectory,
          pdfFileName
        );


      // ======================================
      // SAVE PDF
      // ======================================

      fs.writeFileSync(
        pdfPath,
        req.body
      );


      console.log(
        "COPYLEAKS PDF SAVED:",
        pdfFileName
      );


      // ======================================
      // SAVE TO DATABASE
      // ======================================

      const [updateResult] =
    await db.promise().query(
        `
        UPDATE copyleaks_scans

        SET
            pdf_report_file_name = ?,
            pdf_report_status = 'completed'

        WHERE
            scan_id = ?
            AND pdf_report_status <> 'completed'
        `,
        [
            pdfFileName,
            scanId
        ]
    );


      if (
    updateResult.affectedRows === 0
) {

    const [existingRows] =
        await db.promise().query(
            `
            SELECT
                pdf_report_status,
                pdf_report_file_name

            FROM copyleaks_scans

            WHERE scan_id = ?

            LIMIT 1
            `,
            [
                scanId
            ]
        );


    // ======================================
    // PDF ALREADY COMPLETED
    // ======================================

    if (
        existingRows.length &&
        existingRows[0].pdf_report_status ===
            "completed"
    ) {

        /*
         * Another PDF callback already
         * completed this scan.
         *
         * Delete only this duplicate file.
         */
        try {

            fs.unlinkSync(
                pdfPath
            );

        }
        catch {
            // Ignore duplicate cleanup failure.
        }


        console.log(
            "COPYLEAKS DUPLICATE/LATE PDF IGNORED:",
            {
                scanId,
                exportId
            }
        );


        return res.sendStatus(
            200
        );

    }


    // ======================================
    // SCAN REALLY DOES NOT EXIST
    // ======================================

    console.warn(
        "COPYLEAKS PDF SCAN NOT FOUND:",
        {
            scanId,
            exportId
        }
    );


    try {

        fs.unlinkSync(
            pdfPath
        );

    }
    catch {
        // Ignore cleanup failure.
    }


    return res.sendStatus(
        404
    );

}


      return res.sendStatus(
        200
      );

    }

    catch (
      error
    ) {

      console.error(
        "COPYLEAKS PDF EXPORT ERROR:",
        error
      );


      return res.sendStatus(
        500
      );

    }

  }
);
// ==========================================
// COPYLEAKS EXPORT - COMPLETED
// ==========================================

app.post(
  "/api/copyleaks/export/:scanId/:exportId/completed",
  async (req, res) => {
    try {
      // ==========================================
      // VERIFY EXPORT SECRET
      // ==========================================

      if (req.query.token !== process.env.COPYLEAKS_EXPORT_SECRET) {
        return res.status(401).json({
          success: false,
        });
      }

      // ==========================================
      // PARAMETERS
      // ==========================================

      const { scanId, exportId } = req.params;

      console.log("================================");

      console.log("COPYLEAKS EXPORT COMPLETED");

      console.log("SCAN ID:", scanId);

      console.log("EXPORT ID:", exportId);

      console.log(JSON.stringify(req.body, null, 2));

      console.log("================================");

      // ==========================================
      // CHECK EXPORT RESULT
      // ==========================================

      const completed = req.body?.completed === true;

      const tasks = Array.isArray(req.body?.tasks) ? req.body.tasks : [];
const pdfTask =
    tasks.find(
        (task) =>
            String(
                task?.endpoint || ""
            ).includes(
                "/pdf"
            )
    );


const pdfDelivered =
    Boolean(
        pdfTask &&
        pdfTask.isHealthy === true &&
        Number(
            pdfTask.httpStatusCode
        ) >= 200 &&
        Number(
            pdfTask.httpStatusCode
        ) < 300
    );


const pdfFailed =
    Boolean(
        pdfTask &&
        !pdfDelivered
    );


let pdfReportStatus;


if (
    pdfDelivered
) {

    pdfReportStatus =
        "completed";

}
else if (
    pdfFailed
) {

    pdfReportStatus =
        "error";

}
else {

    /*
     * No PDF task was returned.
     *
     * This does NOT automatically mean
     * PDF generation failed.
     */

    pdfReportStatus =
        "processing";

}
      const allHealthy =
        tasks.length > 0 &&
        tasks.every(
          (task) =>
            task?.isHealthy === true &&
            Number(task?.httpStatusCode) >= 200 &&
            Number(task?.httpStatusCode) < 300,
        );

      const exportStatus = completed && allHealthy ? "completed" : "error";

      // ==========================================
      // GENERATE HOSTED REPORT TOKEN
      // ==========================================

      const reportAccessToken = crypto.randomBytes(32).toString("hex");

      // ==========================================
      // UPDATE DATABASE
      // ==========================================

      const [updateResult] = await db.promise().query(
        `
                    UPDATE copyleaks_scans

                  SET
    export_status =
    CASE

        WHEN export_status = 'completed'
        THEN 'completed'

        ELSE ?

    END,

    export_completed_json = ?,

   pdf_report_status =
    CASE

        WHEN pdf_report_status = 'completed'
        THEN 'completed'

        ELSE ?

    END,

    report_access_token =
        CASE

            WHEN ? = 'completed'
            THEN COALESCE(
                report_access_token,
                ?
            )

            ELSE report_access_token

        END

                    WHERE
                        scan_id = ?
                        AND export_id = ?
                    `,
    [
    exportStatus,

    JSON.stringify(
        req.body
    ),

    pdfReportStatus,

    exportStatus,

    reportAccessToken,

    scanId,

    exportId
],
      );
// ==========================================
// VERIFY DATABASE RECORD EXISTS
// ==========================================

if (
    updateResult.affectedRows === 0
) {

    console.warn(
        "COPYLEAKS EXPORT RECORD NOT FOUND OR STALE:",
        {
            scanId,
            exportId
        }
    );


    /*
     * Do not schedule a PDF retry for an
     * outdated export callback.
     */

    return res.status(200).json({
        success: true,
        ignored:
            true,
        message:
            "Outdated Copyleaks export callback ignored."
    });

}


// ==========================================
// PDF TASK MISSING
// ==========================================

if (
    completed &&
    !pdfTask
) {

    console.warn(
        "COPYLEAKS PDF TASK MISSING:",
        {
            scanId,
            exportId
        }
    );


    await db.promise().query(
        `
        UPDATE copyleaks_scans

        SET
            pdf_report_status = 'error'

        WHERE
            scan_id = ?
            AND pdf_report_status <> 'completed'
        `,
        [
            scanId
        ]
    );

}


      console.log("COPYLEAKS EXPORT STATUS:", exportStatus);

      console.log("COPYLEAKS EXPORT DATABASE UPDATED");

      // ==========================================
      // ACKNOWLEDGE WEBHOOK
      // ==========================================

      return res.status(200).json({
        success: true,
        exportStatus,
      });
    } catch (error) {
      console.error("COPYLEAKS EXPORT COMPLETE ERROR:", error);

      return res.status(500).json({
        success: false,
      });
    }
  },
);

app.post(
    "/student/plagiarism-manuscript/upload",

    isLoggedIn,

    handlePlagiarismUpload,

    async (req, res) => {

        try {

            // =====================================================
            // AUTH
            // =====================================================

            if (
                !req.session.user ||
                req.session.user.role !== "Student"
            ) {

                if (req.file) {

                    fs.unlink(
                        req.file.path,
                        () => {}
                    );

                }


                return res.status(401).json({
                    success: false,
                    message: "Unauthorized."
                });

            }


            const studentId =
                req.session.user.id;


            // =====================================================
            // FILE REQUIRED
            // =====================================================

            if (!req.file) {

                return res.status(400).json({
                    success: false,
                    message:
                        "Please select a PDF manuscript."
                });

            }


            // =====================================================
            // FIND STUDENT GROUP
            // =====================================================

            const [groupRows] =
                await db.promise().query(
                    `
                    SELECT
                        gm.group_id,
                        g.title

                    FROM group_members gm

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           gm.group_id

                    WHERE gm.user_id = ?

                    LIMIT 1
                    `,
                    [
                        studentId
                    ]
                );


            if (!groupRows.length) {

                fs.unlink(
                    req.file.path,
                    () => {}
                );


                return res.status(404).json({
                    success: false,
                    message:
                        "You do not belong to a manuscript group."
                });

            }


            const groupId =
                groupRows[0].group_id;


            // =====================================================
            // REPLACEMENT REQUEST
            // =====================================================

            const replaceSubmissionIdRaw =
                req.body?.replaceSubmissionId;


            let replaceSubmissionId =
                null;


            if (
                replaceSubmissionIdRaw !==
                    undefined &&
                replaceSubmissionIdRaw !==
                    null &&
                String(
                    replaceSubmissionIdRaw
                ).trim() !== ""
            ) {

                replaceSubmissionId =
                    Number.parseInt(
                        replaceSubmissionIdRaw,
                        10
                    );


                if (
                    !Number.isInteger(
                        replaceSubmissionId
                    ) ||
                    replaceSubmissionId <= 0
                ) {

                    fs.unlink(
                        req.file.path,
                        () => {}
                    );


                    return res.status(400).json({
                        success: false,
                        message:
                            "Invalid manuscript replacement request."
                    });

                }

            }


            // =====================================================
            // REPLACE EXISTING WAITING SUBMISSION
            // =====================================================

            if (replaceSubmissionId) {

                /*
                 * The submission must:
                 *
                 * 1. Exist
                 * 2. Belong to the student's group
                 * 3. Still have status = waiting
                 */

                const [existingRows] =
                    await db.promise().query(
                        `
                        SELECT
                            submission_id,
                            group_id,
                            uploaded_by,
                            file_name,
                            stored_file_name,
                            status

                        FROM plagiarism_submissions

                        WHERE
                            submission_id = ?
                            AND group_id = ?

                        LIMIT 1
                        `,
                        [
                            replaceSubmissionId,
                            groupId
                        ]
                    );


                if (!existingRows.length) {

                    fs.unlink(
                        req.file.path,
                        () => {}
                    );


                    return res.status(404).json({
                        success: false,
                        message:
                            "The manuscript you are trying to replace was not found."
                    });

                }


                const existingSubmission =
                    existingRows[0];


                // =================================================
                // DO NOT REPLACE WHILE SCANNING
                // =================================================

                if (
                    existingSubmission.status ===
                    "scanning"
                ) {

                    fs.unlink(
                        req.file.path,
                        () => {}
                    );


                    return res.status(409).json({
                        success: false,
                        message:
                            "This manuscript is already being scanned and can no longer be replaced."
                    });

                }


                // =================================================
                // ONLY WAITING FILE CAN BE REPLACED
                // =================================================

                if (
                    existingSubmission.status !==
                    "waiting"
                ) {

                    fs.unlink(
                        req.file.path,
                        () => {}
                    );


                    return res.status(409).json({
                        success: false,
                        message:
                            "Only a manuscript waiting for scanning can be replaced."
                    });

                }


                // =================================================
                // SAVE OLD FILE NAME BEFORE UPDATE
                // =================================================

                const oldStoredFileName =
                    existingSubmission
                        .stored_file_name
                        ? path.basename(
                            existingSubmission
                                .stored_file_name
                        )
                        : null;


                // =================================================
                // UPDATE SAME SUBMISSION
                //
                // IMPORTANT:
                // Reset Copyleaks pre-check information because
                // it belongs to the OLD PDF.
                // =================================================

                const [updateResult] =
                    await db.promise().query(
                        `
                        UPDATE plagiarism_submissions

                        SET
                            uploaded_by = ?,
                            file_name = ?,
                            stored_file_name = ?,

                            status = 'waiting',

                            uploaded_at = NOW(),

                            copyleaks_precheck_scan_id = NULL,
                            copyleaks_word_count = NULL,
                            copyleaks_required_credits = NULL,
                            copyleaks_price_check_started_at = NULL,
                            copyleaks_price_checked_at = NULL

                        WHERE
                            submission_id = ?
                            AND group_id = ?
                            AND status = 'waiting'
                        `,
                        [
                            studentId,

                            req.file.originalname,

                            req.file.filename,

                            replaceSubmissionId,

                            groupId
                        ]
                    );


                /*
                 * The status condition above is intentional.
                 *
                 * If the Chairperson started scanning at almost
                 * the same time that the Student clicked Replace,
                 * affectedRows becomes 0 and we DO NOT replace it.
                 */

                if (
                    updateResult.affectedRows === 0
                ) {

                    fs.unlink(
                        req.file.path,
                        () => {}
                    );


                    return res.status(409).json({
                        success: false,
                        message:
                            "The manuscript can no longer be replaced because its status has changed."
                    });

                }


                // =================================================
                // DELETE OLD PHYSICAL PDF
                // =================================================

                if (
                    oldStoredFileName &&
                    oldStoredFileName !==
                        req.file.filename
                ) {

                    const oldFilePath =
                        path.join(
                            plagiarismUploadDirectory,
                            oldStoredFileName
                        );


                    fs.unlink(
                        oldFilePath,
                        function (unlinkError) {

                            if (
                                unlinkError &&
                                unlinkError.code !==
                                    "ENOENT"
                            ) {

                                console.error(
                                    "OLD PLAGIARISM FILE DELETE ERROR:",
                                    unlinkError
                                );

                            }

                        }
                    );

                }


                // =================================================
                // SUCCESSFUL REPLACEMENT
                // =================================================

                return res.status(200).json({
                    success: true,

                    replaced: true,

                    message:
                        "Manuscript replaced successfully. Waiting for the Chairperson to scan it.",

                    submissionId:
                        replaceSubmissionId
                });

            }


            // =====================================================
            // NORMAL NEW SUBMISSION
            //
            // If replaceSubmissionId was NOT provided,
            // prevent creation while another active submission
            // already exists.
            // =====================================================

            const [activeSubmissions] =
                await db.promise().query(
                    `
                    SELECT
                        submission_id,
                        status

                    FROM plagiarism_submissions

                    WHERE
                        group_id = ?
                        AND status IN (
                            'waiting',
                            'scanning'
                        )

                    ORDER BY
                        uploaded_at DESC,
                        submission_id DESC

                    LIMIT 1
                    `,
                    [
                        groupId
                    ]
                );


            if (
                activeSubmissions.length
            ) {

                fs.unlink(
                    req.file.path,
                    () => {}
                );


                return res.status(409).json({
                    success: false,

                    message:
                        activeSubmissions[0]
                            .status ===
                            "scanning"

                            ? "Your current manuscript is still being scanned."

                            : "A manuscript is already waiting for the Chairperson to scan."
                });

            }


            // =====================================================
            // CREATE NEW SUBMISSION
            // =====================================================

            const [result] =
                await db.promise().query(
                    `
                    INSERT INTO plagiarism_submissions
                    (
                        group_id,
                        uploaded_by,
                        file_name,
                        stored_file_name,
                        status
                    )

                    VALUES (
                        ?,
                        ?,
                        ?,
                        ?,
                        'waiting'
                    )
                    `,
                    [
                        groupId,

                        studentId,

                        req.file.originalname,

                        req.file.filename
                    ]
                );


            return res.status(201).json({
                success: true,

                replaced: false,

                message:
                    "Manuscript uploaded. Waiting for the Chairperson to scan it.",

                submissionId:
                    result.insertId
            });

        }

        catch (error) {

            console.error(
                "STUDENT PLAGIARISM UPLOAD ERROR:",
                error
            );


            /*
             * Delete the NEW uploaded file when something
             * failed before it was successfully saved.
             */

            if (req.file) {

                fs.unlink(
                    req.file.path,
                    () => {}
                );

            }


            return res.status(500).json({
                success: false,
                message:
                    "Failed to upload manuscript."
            });

        }

    }
);

app.get("/student/plagiarism-manuscript", isLoggedIn, async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "Student") {
      return res.status(401).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const studentId = req.session.user.id;

    const [groupRows] = await db.promise().query(
      `
                    SELECT
                        gm.group_id,
                        g.title

                    FROM group_members gm

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           gm.group_id

                    WHERE gm.user_id = ?

                    LIMIT 1
                    `,
      [studentId],
    );

    if (!groupRows.length) {
      return res.status(404).json({
        success: false,
        message: "No manuscript group found.",
      });
    }

    const group = groupRows[0];

    const [submissions] = await db.promise().query(
      `
SELECT
    submission_id,
    file_name,
    status,
    uploaded_at,
    copyleaks_word_count

FROM plagiarism_submissions

                    WHERE group_id = ?

                    ORDER BY
                        uploaded_at DESC,
                        submission_id DESC

                    LIMIT 1
                    `,
      [group.group_id],
    );

    return res.json({
      success: true,

      group_id: group.group_id,

      group_title: group.title,

      submission: submissions.length ? submissions[0] : null,
    });
  } catch (error) {
    console.error("STUDENT PLAGIARISM MANUSCRIPT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load plagiarism manuscript.",
    });
  }
});

app.get(
  "/student/plagiarism-manuscript/view/:submissionId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Student") {
        return res.sendStatus(401);
      }

      const studentId = req.session.user.id;

      const submissionId = parseInt(req.params.submissionId, 10);

      const [rows] = await db.promise().query(
        `
                    SELECT
                        ps.submission_id,
                        ps.group_id,
                        ps.stored_file_name

                    FROM plagiarism_submissions ps

                    INNER JOIN group_members gm
                        ON gm.group_id =
                           ps.group_id

                    WHERE
                        ps.submission_id = ?
                        AND gm.user_id = ?

                    LIMIT 1
                    `,
        [submissionId, studentId],
      );

      if (!rows.length) {
        return res.sendStatus(404);
      }

      const filePath = path.join(
        __dirname,
        "uploads",
        "plagiarism",
        path.basename(rows[0].stored_file_name),
      );

      if (!fs.existsSync(filePath)) {
        return res.sendStatus(404);
      }

      return res.sendFile(filePath);
    } catch (error) {
      console.error("VIEW STUDENT PLAGIARISM FILE ERROR:", error);

      return res.sendStatus(500);
    }
  },
);

app.get("/student/copyleaks/history", isLoggedIn, async (req, res) => {
  try {
    if (!req.session.user || req.session.user.role !== "Student") {
      return res.status(401).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const studentId = req.session.user.id;

    const [groups] = await db.promise().query(
      `
                    SELECT group_id
                    FROM group_members
                    WHERE user_id = ?
                    LIMIT 1
                    `,
      [studentId],
    );

    if (!groups.length) {
      return res.json({
        success: true,
        scans: [],
      });
    }

    const groupId = groups[0].group_id;

    const [scans] = await db.promise().query(
      `
                    SELECT

                        cs.id
                            AS plagiarism_record_id,

                        cs.scan_id,

                        cs.file_name,

cs.status,

cs.similarity_score,

cs.ai_score,

cs.created_at,

cs.completed_at,

cs.export_status,

cs.pdf_report_status,

                        CONCAT_WS(
                            ' ',
                            u.first_name,
                            u.last_name
                        ) AS scanned_by

                    FROM copyleaks_scans cs

                    LEFT JOIN users u
                        ON u.id = cs.scanned_by

                    WHERE cs.group_id = ?

                    ORDER BY
                        cs.created_at DESC
                    `,
      [groupId],
    );

    return res.json({
      success: true,
      scans,
    });
  } catch (error) {
    console.error("STUDENT COPYLEAKS HISTORY ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load plagiarism history.",
    });
  }
});

app.get(
  "/panelist/copyleaks/history/:groupId",
  isLoggedIn,
  async (req, res) => {
    try {
      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      const groupId = parseInt(req.params.groupId, 10);

      if (!groupId) {
        return res.status(400).json({
          success: false,
          message: "Invalid group.",
        });
      }

      const allowed = await canUserAccessPlagiarismGroup(req, groupId);

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this manuscript.",
        });
      }

      const [scans] = await db.promise().query(
        `
                    SELECT
                        cs.id
                            AS plagiarism_record_id,

                        cs.file_name,

cs.status,

cs.similarity_score,

cs.ai_score,

cs.export_status,

cs.pdf_report_status,

cs.created_at,

cs.completed_at,

                        CONCAT_WS(
                            ' ',
                            u.first_name,
                            u.last_name
                        ) AS scanned_by

                    FROM copyleaks_scans cs

                    LEFT JOIN users u
                        ON u.id =
                           cs.scanned_by

                    WHERE cs.group_id = ?

                    ORDER BY
                        cs.created_at DESC
                    `,
        [groupId],
      );

      return res.json({
        success: true,
        scans,
      });
    } catch (error) {
      console.error("PANELIST COPYLEAKS HISTORY ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load plagiarism history.",
      });
    }
  },
);

// ==========================================
// PANELIST - CURRENT PLAGIARISM SUBMISSION
// ==========================================

app.get(
  "/panelist/plagiarism/submission/:groupId",
  isLoggedIn,
  async (req, res) => {
    try {
      // ==========================================
      // AUTH
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized.",
        });
      }

      // ==========================================
      // GROUP ID
      // ==========================================

      const groupId = parseInt(req.params.groupId, 10);

      if (!groupId) {
        return res.status(400).json({
          success: false,
          message: "Invalid group.",
        });
      }

      // ==========================================
      // VERIFY PANELIST ACCESS
      // ==========================================

      const allowed = await canUserAccessPlagiarismGroup(req, groupId);

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You do not have access to this manuscript.",
        });
      }

      // ==========================================
      // GET GROUP
      // ==========================================

      const [groupRows] = await db.promise().query(
        `
                    SELECT
                        group_id,
                        title

                    FROM \`groups\`

                    WHERE group_id = ?

                    LIMIT 1
                    `,
        [groupId],
      );

      if (!groupRows.length) {
        return res.status(404).json({
          success: false,
          message: "Research group not found.",
        });
      }

      // ==========================================
      // GET LATEST PLAGIARISM SUBMISSION
      // ==========================================

      const [submissions] = await db.promise().query(
        `
SELECT
    submission_id,
    group_id,
    file_name,
    status,
    uploaded_at,
    copyleaks_word_count

FROM plagiarism_submissions

                    WHERE group_id = ?

                    ORDER BY
                        uploaded_at DESC,
                        submission_id DESC

                    LIMIT 1
                    `,
        [groupId],
      );

      // ==========================================
      // RESPONSE
      // ==========================================

      return res.json({
        success: true,

        group_title: groupRows[0].title,

        submission: submissions.length ? submissions[0] : null,
      });
    } catch (error) {
      console.error("PANELIST PLAGIARISM SUBMISSION ERROR:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to load plagiarism submission.",
      });
    }
  },
);

// ==========================================
// PANELIST - VIEW PLAGIARISM SUBMISSION
// ==========================================

app.get(
  "/panelist/plagiarism/submission/view/:submissionId",
  isLoggedIn,
  async (req, res) => {
    try {
      // ==========================================
      // AUTH
      // ==========================================

      if (!req.session.user || req.session.user.role !== "Panelist") {
        return res.sendStatus(401);
      }

      // ==========================================
      // SUBMISSION ID
      // ==========================================

      const submissionId = parseInt(req.params.submissionId, 10);

      if (!submissionId) {
        return res.sendStatus(400);
      }

      // ==========================================
      // GET SUBMISSION
      // ==========================================

      const [rows] = await db.promise().query(
        `
                    SELECT
                        submission_id,
                        group_id,
                        file_name,
                        stored_file_name,
                        status

                    FROM plagiarism_submissions

                    WHERE submission_id = ?

                    LIMIT 1
                    `,
        [submissionId],
      );

      if (!rows.length) {
        return res.sendStatus(404);
      }

      const submission = rows[0];

      // ==========================================
      // VERIFY PANELIST ACCESS
      // ==========================================

      const allowed = await canUserAccessPlagiarismGroup(
        req,
        submission.group_id,
      );

      if (!allowed) {
        return res.sendStatus(403);
      }

      // ==========================================
      // SAFE FILE PATH
      // ==========================================

      const safeFileName = path.basename(submission.stored_file_name);

      const filePath = path.join(
        __dirname,
        "uploads",
        "plagiarism",
        safeFileName,
      );

      // ==========================================
      // VERIFY FILE EXISTS
      // ==========================================

      if (!fs.existsSync(filePath)) {
        console.warn("PANELIST PLAGIARISM FILE NOT FOUND:", filePath);

        return res.sendStatus(404);
      }

      // ==========================================
      // DISPLAY PDF
      // ==========================================

      res.setHeader("Content-Type", "application/pdf");

      res.setHeader(
        "Content-Disposition",
        `inline; filename="${encodeURIComponent(
          submission.file_name || "manuscript.pdf",
        )}"`,
      );

      return res.sendFile(filePath);
    } catch (error) {
      console.error("PANELIST VIEW PLAGIARISM SUBMISSION ERROR:", error);

      return res.sendStatus(500);
    }
  },
);
// ============================================================
// CERTIFICATE HELPERS
// ============================================================

function getFullDepartmentName(
    department
) {

    const names = {

        SIT:
            "School of Information Technology",

        SABM:
            "School of Accountancy and Business Management",

        SPHS:
            "School of Psychology and Human Services",

        STE:
            "School of Teacher Education",

        STHM:
            "School of Tourism and Hospitality Management",

        RD:
            "Research Department"

    };


    return names[
        department
    ] || department || "";

}


function formatCertificatePersonName(
    user
) {

    if (
        !user
    ) {

        return "";

    }


    const middle =
        String(
            user.middle_initial ||
            ""
        )
            .trim()
            .replace(
                /\.$/,
                ""
            );


    return [

        user.first_name,

        middle
            ? `${middle}.`
            : "",

        user.last_name

    ]
        .filter(
            Boolean
        )
        .join(
            " "
        );

}


function getDefaultCertificateTitle(
    user
) {

    if (
        !user
    ) {

        return "";

    }


    if (
        user.role ===
        "Chairperson"
    ) {

        if (
            user.department ===
            "RD"
        ) {

            return "Research Department Chairperson";

        }


        return `${user.department} Chairperson`;

    }


    return user.role || "";

}
// ============================================================
// GENERATE CERTIFICATE PDF FROM SAME HTML/CSS AS PREVIEW
// ============================================================

async function generateOriginalityCertificatePDF({

    outputPath,

    manuscriptTitle,

    researchers,

    department,

    program,

    similarityScore,

    scannedByName,

    scannedByTitle,

    issuedDate

}) {

    let browser =
        null;


    try {

        const markup =
            CertificateTemplate
                .buildCertificateMarkup({

                    manuscriptTitle:
                        manuscriptTitle,

                    researchers:
                        researchers,

                    department:
                        department,

                    program:
                        program,

                    similarityScore:
                        similarityScore,

                    scannedByName:
                        scannedByName,

                    scannedByTitle:
                        scannedByTitle,

                    issuedDate:
                        issuedDate

                });


        const html =
`
<!DOCTYPE html>

<html>

<head>

    <meta charset="UTF-8">

    <style>

        ${CertificateTemplate.css}

    </style>

</head>


<body>

    ${markup}

</body>

</html>
`;


        browser =
            await puppeteer.launch({

                headless:
                    true,

                args: [

                    "--no-sandbox",

                    "--disable-setuid-sandbox"

                ]

            });


        const page =
            await browser.newPage();


        await page.setContent(
            html,
            {

                waitUntil:
                    "networkidle0"

            }
        );


        await page.evaluate(
            async () => {

                if (
                    document.fonts
                ) {

                    await document
                        .fonts
                        .ready;

                }

            }
        );


        await page.pdf({

            path:
                outputPath,

            printBackground:
                true,

            preferCSSPageSize:
                true,

            margin: {

                top:
                    "0",

                right:
                    "0",

                bottom:
                    "0",

                left:
                    "0"

            }

        });

    }

    finally {

        if (
            browser
        ) {

            await browser.close();

        }

    }

}
// ============================================================
// GET CERTIFICATE DATA
// CHAIRPERSON / PANELIST / STUDENT
// ============================================================

app.get(
    "/copyleaks/certificate-data/:recordId",

    isLoggedIn,

    async (
        req,
        res
    ) => {

        try {

            const recordId =
                parseInt(
                    req.params.recordId,
                    10
                );


            if (
                !recordId
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "Invalid plagiarism record."

                });

            }


            // ==========================================
            // GET SCAN
            // ==========================================

            const [rows] =
                await db.promise().query(
                    `
                    SELECT
                        cs.id,
                        cs.group_id,
                        cs.status,
                        cs.similarity_score,

                        g.title
                            AS group_title,

                        g.department,

                        u.first_name
                            AS scanned_first_name,

                        u.middle_initial
                            AS scanned_middle_initial,

                        u.last_name
                            AS scanned_last_name,

                        u.role
                            AS scanned_role,

                        u.department
                            AS scanned_department

                    FROM copyleaks_scans cs

                    INNER JOIN \`groups\` g
                        ON g.group_id =
                           cs.group_id

                    LEFT JOIN users u
                        ON u.id =
                           cs.scanned_by

                    WHERE
                        cs.id = ?

                    LIMIT 1
                    `,
                    [
                        recordId
                    ]
                );


            if (
                !rows.length
            ) {

                return res.status(
                    404
                ).json({

                    success:
                        false,

                    message:
                        "Plagiarism record not found."

                });

            }


            const scan =
                rows[0];


            // ==========================================
            // ACCESS CONTROL
            // ==========================================

            const allowed =
                await canUserAccessPlagiarismGroup(
                    req,
                    scan.group_id
                );


            if (
                !allowed
            ) {

                return res.status(
                    403
                ).json({

                    success:
                        false,

                    message:
                        "You do not have access to this certificate."

                });

            }


            // ==========================================
            // GROUP MEMBERS
            // ==========================================

            const [members] =
                await db.promise().query(
                    `
                    SELECT
                        u.first_name,
                        u.middle_initial,
                        u.last_name

                    FROM group_members gm

                    INNER JOIN users u
                        ON u.id =
                           gm.user_id

                    WHERE
                        gm.group_id = ?

                    ORDER BY
                        u.last_name ASC,
                        u.first_name ASC
                    `,
                    [
                        scan.group_id
                    ]
                );


            const researcherNames =
                members.map(
                    member =>
                        formatCertificatePersonName(
                            member
                        )
                );


            // ==========================================
            // EXISTING CERTIFICATE
            // ==========================================

            const [certificateRows] =
                await db.promise().query(
                    `
                    SELECT
                        certificate_id,
                        manuscript_title,
                        researchers_json,
                        department,
                        program,
                        similarity_score,
                        scanned_by_name,
                        scanned_by_title,

                        DATE_FORMAT(
                            issued_date,
                            '%Y-%m-%d'
                        )
                            AS issued_date,

                        file_name,

                        created_at,
                        updated_at

                    FROM plagiarism_certificates

                    WHERE
                        plagiarism_record_id = ?

                    LIMIT 1
                    `,
                    [
                        recordId
                    ]
                );


            const existing =
                certificateRows.length
                    ? certificateRows[0]
                    : null;


            let researchers =
                researcherNames;


            if (
                existing
            ) {

                try {

                    researchers =
                        JSON.parse(
                            existing
                                .researchers_json
                        );

                }
                catch {

                    researchers =
                        researcherNames;

                }

            }


            // ==========================================
            // SCANNED BY DEFAULT
            // ==========================================

            const scannedUser = {

                first_name:
                    scan.scanned_first_name,

                middle_initial:
                    scan.scanned_middle_initial,

                last_name:
                    scan.scanned_last_name,

                role:
                    scan.scanned_role,

                department:
                    scan.scanned_department

            };


            const threshold =
                Number(
                    process.env
                        .SIMILARITY_CERTIFICATE_THRESHOLD ||
                    15
                );


            const similarityScore =
                Number(
                    scan.similarity_score
                );


            const canGenerate =
                scan.status ===
                    "completed" &&
                Number.isFinite(
                    similarityScore
                ) &&
                similarityScore <=
                    threshold;


            return res.json({

                success:
                    true,

                generated:
                    Boolean(
                        existing &&
                        existing.file_name
                    ),

                canGenerate:
                    canGenerate,

                threshold:
                    threshold,

                data: {

                    manuscriptTitle:
                        existing
                            ?.manuscript_title ||
                        scan.group_title ||
                        "",

                    researchers:
                        researchers,

                    department:
                        existing
                            ?.department ||
                        getFullDepartmentName(
                            scan.department
                        ),

                    program:
                        existing
                            ?.program ||
                        "",

                    similarityScore:
                        similarityScore,

                    scannedByName:
                        existing
                            ?.scanned_by_name ||
                        formatCertificatePersonName(
                            scannedUser
                        ),

                    scannedByTitle:
                        existing
                            ?.scanned_by_title ||
                        getDefaultCertificateTitle(
                            scannedUser
                        ),

                    issuedDate:
                        existing
                            ?.issued_date ||
                        new Date()
                            .toISOString()
                            .slice(
                                0,
                                10
                            )

                }

            });

        }
        catch (
            error
        ) {

            console.error(
                "CERTIFICATE DATA ERROR:",
                error
            );


            return res.status(
                500
            ).json({

                success:
                    false,

                message:
                    "Failed to load certificate information."

            });

        }

    }
);
// ============================================================
// CHAIRPERSON - GENERATE / REGENERATE CERTIFICATE
// ============================================================

app.post(
    "/chairperson/copyleaks/generate-certificate/:recordId",

    isLoggedIn,

    async (
        req,
        res
    ) => {

        try {

            // ==========================================
            // CHAIRPERSON ONLY
            // ==========================================

            if (
                !req.session.user ||
                req.session.user.role !==
                    "Chairperson"
            ) {

                return res.status(
                    403
                ).json({

                    success:
                        false,

                    message:
                        "Only a Chairperson can generate this certificate."

                });

            }


            const recordId =
                parseInt(
                    req.params.recordId,
                    10
                );


            if (
                !recordId
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "Invalid plagiarism record."

                });

            }


            const {

                manuscriptTitle,

                researchers,

                department,

                program,

                scannedByName,

                scannedByTitle,

                issuedDate

            } = req.body;


            // ==========================================
            // VALIDATE EDITABLE FIELDS
            // ==========================================

            if (
                !String(
                    manuscriptTitle ||
                    ""
                ).trim()
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "Manuscript title is required."

                });

            }


            if (
                !Array.isArray(
                    researchers
                ) ||
                researchers.length ===
                    0
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "At least one researcher is required."

                });

            }


            if (
                !String(
                    department ||
                    ""
                ).trim()
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "Department is required."

                });

            }


            if (
                !String(
                    program ||
                    ""
                ).trim()
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "Course / Program is required."

                });

            }


            if (
                !String(
                    scannedByName ||
                    ""
                ).trim()
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "Scanned / Certified By name is required."

                });

            }


            if (
                !/^\d{4}-\d{2}-\d{2}$/.test(
                    String(
                        issuedDate ||
                        ""
                    )
                )
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "A valid issue date is required."

                });

            }


            // ==========================================
            // GET ACTUAL SCAN
            // ==========================================

            const [rows] =
                await db.promise().query(
                    `
                    SELECT
                        cs.id,
                        cs.group_id,
                        cs.status,
                        cs.similarity_score

                    FROM copyleaks_scans cs

                    WHERE
                        cs.id = ?

                    LIMIT 1
                    `,
                    [
                        recordId
                    ]
                );


            if (
                !rows.length
            ) {

                return res.status(
                    404
                ).json({

                    success:
                        false,

                    message:
                        "Plagiarism scan not found."

                });

            }


            const scan =
                rows[0];


            const allowed =
                await verifyChairpersonGroupAccess(
                    req,
                    scan.group_id
                );


            if (
                !allowed
            ) {

                return res.status(
                    403
                ).json({

                    success:
                        false,

                    message:
                        "You do not have access to this research group."

                });

            }


            if (
                scan.status !==
                "completed"
            ) {

                return res.status(
                    409
                ).json({

                    success:
                        false,

                    message:
                        "The plagiarism scan must be completed first."

                });

            }


            // ==========================================
            // REAL COPYLEAKS SCORE
            // ==========================================

            const similarityScore =
                Number(
                    scan.similarity_score
                );


            if (
                !Number.isFinite(
                    similarityScore
                )
            ) {

                return res.status(
                    409
                ).json({

                    success:
                        false,

                    message:
                        "The scan does not have a valid similarity score."

                });

            }


            const threshold =
                Number(
                    process.env
                        .SIMILARITY_CERTIFICATE_THRESHOLD ||
                    15
                );


            if (
                similarityScore >
                threshold
            ) {

                return res.status(
                    409
                ).json({

                    success:
                        false,

                    message:
                        `Certificate cannot be generated because the similarity score exceeds the ${threshold}% threshold.`

                });

            }


            // ==========================================
            // PRIVATE CERTIFICATE DIRECTORY
            // ==========================================

            const certificateDirectory =
                path.join(
                    __dirname,
                    "private",
                    "certificates"
                );


            fs.mkdirSync(
                certificateDirectory,
                {
                    recursive:
                        true
                }
            );


            const fileName =
                `originality-certificate-${recordId}.pdf`;


            const outputPath =
                path.join(
                    certificateDirectory,
                    fileName
                );


            const cleanResearchers =
                researchers
                    .map(
                        item =>
                            String(
                                item ||
                                ""
                            ).trim()
                    )
                    .filter(
                        Boolean
                    );


            // ==========================================
            // CREATE PDF
            // ==========================================

            await generateOriginalityCertificatePDF({

    outputPath:
        outputPath,

    manuscriptTitle:
        String(
            manuscriptTitle
        ).trim(),

    researchers:
        cleanResearchers,

    department:
        String(
            department
        ).trim(),

    program:
        String(
            program
        ).trim(),

    similarityScore:
        similarityScore,

    scannedByName:
        String(
            scannedByName
        ).trim(),

    scannedByTitle:
        String(
            scannedByTitle ||
            ""
        ).trim(),

    issuedDate:
        issuedDate

});


            // ==========================================
            // INSERT OR UPDATE CERTIFICATE
            // ==========================================

            await db.promise().query(
                `
                INSERT INTO plagiarism_certificates
                (
                    plagiarism_record_id,
                    group_id,
                    manuscript_title,
                    researchers_json,
                    department,
                    program,
                    similarity_score,
                    scanned_by_name,
                    scanned_by_title,
                    issued_date,
                    file_name,
                    generated_by
                )

                VALUES
                (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                )

                ON DUPLICATE KEY UPDATE

                    manuscript_title =
                        VALUES(manuscript_title),

                    researchers_json =
                        VALUES(researchers_json),

                    department =
                        VALUES(department),

                    program =
                        VALUES(program),

                    similarity_score =
                        VALUES(similarity_score),

                    scanned_by_name =
                        VALUES(scanned_by_name),

                    scanned_by_title =
                        VALUES(scanned_by_title),

                    issued_date =
                        VALUES(issued_date),

                    file_name =
                        VALUES(file_name),

                    generated_by =
                        VALUES(generated_by),

                    updated_at =
                        CURRENT_TIMESTAMP
                `,
                [

                    recordId,

                    scan.group_id,

                    String(
                        manuscriptTitle
                    ).trim(),

                    JSON.stringify(
                        cleanResearchers
                    ),

                    String(
                        department
                    ).trim(),

                    String(
                        program
                    ).trim(),

                    similarityScore,

                    String(
                        scannedByName
                    ).trim(),

                    String(
                        scannedByTitle ||
                        ""
                    ).trim(),

                    issuedDate,

                    fileName,

                    req.session.user.id

                ]
            );


            return res.json({

                success:
                    true,

                generated:
                    true,

                message:
                    "Certificate generated successfully."

            });

        }
        catch (
            error
        ) {

            console.error(
                "GENERATE CERTIFICATE ERROR:",
                error
            );


            return res.status(
                500
            ).json({

                success:
                    false,

                message:
                    "Failed to generate certificate."

            });

        }

    }
);
// ============================================================
// DOWNLOAD GENERATED CERTIFICATE
// ============================================================

app.get(
    "/copyleaks/certificate/:recordId",

    isLoggedIn,

    async (
        req,
        res
    ) => {

        try {

            const recordId =
                parseInt(
                    req.params.recordId,
                    10
                );


            if (
                !recordId
            ) {

                return res.status(
                    400
                ).json({

                    success:
                        false,

                    message:
                        "Invalid certificate."

                });

            }


            const [rows] =
                await db.promise().query(
                    `
                    SELECT
                        pc.group_id,
                        pc.file_name,
                        pc.manuscript_title

                    FROM plagiarism_certificates pc

                    WHERE
                        pc.plagiarism_record_id = ?

                    LIMIT 1
                    `,
                    [
                        recordId
                    ]
                );


            if (
                !rows.length
            ) {

                return res.status(
                    404
                ).json({

                    success:
                        false,

                    message:
                        "The certificate has not been generated yet."

                });

            }


            const certificate =
                rows[0];


            const allowed =
                await canUserAccessPlagiarismGroup(
                    req,
                    certificate.group_id
                );


            if (
                !allowed
            ) {

                return res.status(
                    403
                ).json({

                    success:
                        false,

                    message:
                        "You do not have access to this certificate."

                });

            }


            const safeFileName =
                path.basename(
                    certificate.file_name
                );


            const certificatePath =
                path.join(
                    __dirname,
                    "private",
                    "certificates",
                    safeFileName
                );


            if (
                !fs.existsSync(
                    certificatePath
                )
            ) {

                return res.status(
                    404
                ).json({

                    success:
                        false,

                    message:
                        "Certificate PDF was not found."

                });

            }


            return res.download(
                certificatePath,
                `Certificate-of-Manuscript-Originality-${recordId}.pdf`
            );

        }
        catch (
            error
        ) {

            console.error(
                "CERTIFICATE DOWNLOAD ERROR:",
                error
            );


            return res.status(
                500
            ).json({

                success:
                    false,

                message:
                    "Unable to download certificate."

            });

        }

    }
);
//USER MANAGEMENT
app.get("/chairperson/user-management-data", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Chairperson") {
    return res.status(403).json({ error: "Access denied" });
  }

  const userDepartment = req.session.user.department;
  const selectedDept = req.query.department;

  let departmentSql = `
    SELECT
        department,
        SUM(CASE WHEN role='Student' THEN 1 ELSE 0 END) AS students,
        SUM(CASE WHEN role='Panelist' THEN 1 ELSE 0 END) AS panelists
    FROM users
`;

  let departmentParams = [];

  if (userDepartment !== "RD") {
    departmentSql += ` WHERE department = ? `;
    departmentParams.push(userDepartment);
  }

  departmentSql += ` GROUP BY department`;

  const chairpersonSql = `
    SELECT
        id,
        first_name,
        middle_initial,
        last_name,
        department,
        email,
        profile_pic,
        role
    FROM users
    WHERE role='Chairperson'
`;

  db.query(departmentSql, departmentParams, (err, departmentResults) => {
    if (err) return res.json({ status: "error" });

    db.query(chairpersonSql, (err2, chairpersonResults) => {
      if (err2) return res.json({ status: "error" });

      // 👉 ONLY filter when department is selected
      if (!selectedDept) {
        return res.json({
          departments: departmentResults,
          chairpersons: chairpersonResults,
          panelists: [],
          students: [],
        });
      }

      let panelistSql = `
SELECT
    id,
    first_name,
    middle_initial,
    last_name,
    email,
    department,
    role,
    profile_pic
FROM users
WHERE role='Panelist'
`;

      let panelistParams = [];

      if (userDepartment === "RD") {
        panelistSql += ` AND department=?`;
        panelistParams.push(selectedDept);
      } else {
        panelistSql += ` AND department=?`;
        panelistParams.push(userDepartment);
      }

      let studentSql = `
SELECT
    id,
    first_name,
    middle_initial,
    last_name,
    email,
    department,
    role,
    year_level,
    block,
    profile_pic
FROM users
WHERE role='Student'
`;

      let studentParams = [];

      if (userDepartment === "RD") {
        studentSql += ` AND department=?`;
        studentParams.push(selectedDept);
      } else {
        studentSql += ` AND department=?`;
        studentParams.push(userDepartment);
      }

      db.query(panelistSql, panelistParams, (err3, panelistResults) => {
        if (err3) return res.json({ status: "error" });

        db.query(studentSql, studentParams, (err4, studentResults) => {
          if (err4) return res.json({ status: "error" });

          res.json({
            departments: departmentResults,
            chairpersons: chairpersonResults,
            panelists: panelistResults,
            students: studentResults,
          });
        });
      });
    });
  });
});

app.get("/api/students/:id", isLoggedIn, (req, res) => {
  const sql = `
        SELECT *
        FROM users
        WHERE id = ?
        AND role = 'Student'
    `;

  db.query(sql, [req.params.id], (err, result) => {
    if (err) {
      return res.status(500).json({ error: err });
    }

    if (result.length === 0) {
      return res.status(404).json({ error: "Student not found" });
    }

    res.json(result[0]);
  });
});

app.get("/api/panelists/:id", isLoggedIn, (req, res) => {
  const sql = `
        SELECT *
        FROM users
        WHERE id = ?
        AND role = 'Panelist'
    `;

  db.query(sql, [req.params.id], (err, result) => {
    if (err) {
      return res.status(500).json({ error: err });
    }

    if (result.length === 0) {
      return res.status(404).json({ error: "Panelist not found" });
    }

    res.json(result[0]);
  });
});

app.put("/api/students/:id/update", isLoggedIn, (req, res) => {
  const userDepartment = req.session.user.department;

  db.query(
    "SELECT department FROM users WHERE id = ?",
    [req.params.id],
    (err, result) => {
      if (err) {
        return res.status(500).json({ error: err });
      }

      if (result.length === 0) {
        return res.status(404).json({ error: "User not found." });
      }

      const targetDepartment = result[0].department;

      if (userDepartment !== "RD" && targetDepartment !== userDepartment) {
        return res.status(403).json({
          error: "Access denied.",
        });
      }

      const {
        first_name,
        middle_initial,
        last_name,
        department,
        year_level,
        block,
        position,
      } = req.body;

      const sql = `
                UPDATE users
                SET
                    first_name=?,
                    middle_initial=?,
                    last_name=?,
                    department=?,
                    year_level=?,
                    block=?,
                    role=?
                WHERE id=?
            `;

      db.query(
        sql,
        [
          first_name,
          middle_initial,
          last_name,
          department,
          year_level,
          block,
          position,
          req.params.id,
        ],
        (err) => {
          if (err) {
            return res.status(500).json({ error: err });
          }

          res.json({ success: true });
        },
      );
    },
  );
});

app.put(
  "/api/panelists/:id/update",
  isLoggedIn,
  (req, res) => {

    const loggedInUser = req.session?.user;

    if (
      !loggedInUser ||
      loggedInUser.role !== "Chairperson"
    ) {
      return res.status(403).json({
        success: false,
        message: "Access denied.",
      });
    }

    const userDepartment =
      loggedInUser.department;

    const {
      first_name,
      middle_initial,
      last_name,
      department,
      role,
    } = req.body;


    // ============================================
    // VALIDATE ROLE
    // ============================================

    const allowedRoles = [
      "Student",
      "Panelist",
      "Chairperson",
    ];

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid account position.",
      });
    }


    // ============================================
    // ONLY RD CAN PROMOTE TO CHAIRPERSON
    // ============================================

    if (
      role === "Chairperson" &&
      userDepartment !== "RD"
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Only the Research Department Chairperson can promote a Panelist to Chairperson.",
      });
    }


    // ============================================
    // FIND TARGET USER
    // ============================================

    db.query(
      `
        SELECT
          id,
          department,
          role
        FROM users
        WHERE id = ?
      `,
      [req.params.id],
      (err, result) => {

        if (err) {
          console.error(
            "GET PANELIST FOR UPDATE ERROR:",
            err,
          );

          return res.status(500).json({
            success: false,
            message:
              "Unable to retrieve the user.",
          });
        }


        if (result.length === 0) {
          return res.status(404).json({
            success: false,
            message: "User not found.",
          });
        }


        const targetUser =
          result[0];

        const targetDepartment =
          targetUser.department;


        // ============================================
        // DEPARTMENT CHAIRPERSON CAN ONLY EDIT
        // USERS CURRENTLY IN THEIR DEPARTMENT
        //
        // Example:
        // SIT Chairperson can edit SIT Panelists.
        // They may transfer that Panelist to STE,
        // STHM, SABM, SPHS, etc.
        // ============================================

        if (
          userDepartment !== "RD" &&
          targetDepartment !== userDepartment
        ) {
          return res.status(403).json({
            success: false,
            message:
              "You can only manage users currently assigned to your department.",
          });
        }


        // ============================================
        // VALIDATE DEPARTMENT
        // ============================================

        const allowedDepartments = [
          "SABM",
          "SIT",
          "SPHS",
          "STE",
          "STHM",
        ];

        if (
          !allowedDepartments.includes(
            department
          )
        ) {
          return res.status(400).json({
            success: false,
            message:
              "Invalid department.",
          });
        }


        // ============================================
        // UPDATE USER
        // ============================================

        const sql = `
          UPDATE users
          SET
            first_name = ?,
            middle_initial = ?,
            last_name = ?,
            department = ?,
            role = ?
          WHERE id = ?
        `;


        db.query(
          sql,
          [
            first_name,
            middle_initial,
            last_name,
            department,
            role,
            req.params.id,
          ],
          (err) => {

            if (err) {
              console.error(
                "UPDATE PANELIST ERROR:",
                err,
              );

              return res.status(500).json({
                success: false,
                message:
                  "Unable to update the account.",
              });
            }


            return res.json({
              success: true,
              message:
                "Account updated successfully.",
            });
          },
        );
      },
    );
  },
);

app.delete("/api/users/:role/:id/delete", isLoggedIn, (req, res) => {
  const userDepartment = req.session.user.department;

  let sql;
  let params;

  if (userDepartment === "RD") {
    sql = `
        DELETE FROM users
        WHERE id=?
        AND role=?
    `;

    params = [req.params.id, req.params.role];
  } else {
    sql = `
        DELETE FROM users
        WHERE id=?
        AND role=?
        AND department=?
    `;

    params = [req.params.id, req.params.role, userDepartment];
  }

  db.query(sql, [req.params.id, req.params.role], (err) => {
    if (err) {
      return res.status(500).json({ error: err });
    }

    res.json({ success: true });
  });
});

app.delete("/api/students/:id/delete-avatar", isLoggedIn, (req, res) => {
  db.query(
    `UPDATE users 
         SET profile_pic = 'defaultavatar.png'
         WHERE id = ?`,
    [req.params.id],
    (err) => {
      if (err) {
        return res.status(500).json({ error: err });
      }

      res.json({ success: true });
    },
  );
});

app.delete("/api/panelists/:id/delete-avatar", isLoggedIn, (req, res) => {
  db.query(
    "UPDATE users SET profile_pic=? WHERE id=?",
    ["defaultavatar.png", req.params.id],
    (err) => {
      if (err) {
        return res.status(500).json({ error: err });
      }

      res.json({ success: true });
    },
  );
});
app.get("/api/chairpersons/:id", isLoggedIn, (req, res) => {
  if (req.session.user.department !== "RD") {
    return res.status(403).json({
      error: "Access denied.",
    });
  }
  const sql = `
        SELECT *
        FROM users
        WHERE id = ?
        AND role = 'Chairperson'
    `;

  db.query(sql, [req.params.id], (err, result) => {
    if (err) {
      return res.status(500).json({ error: err });
    }

    if (result.length === 0) {
      return res.status(404).json({
        error: "Chairperson not found",
      });
    }

    res.json(result[0]);
  });
});

app.put("/api/chairpersons/:id/update", isLoggedIn, (req, res) => {
  if (req.session.user.department !== "RD") {
    return res.status(403).json({
      error: "Access denied.",
    });
  }
  const { first_name, middle_initial, last_name, department, role } = req.body;

  const sql = `
        UPDATE users
        SET
            first_name=?,
            middle_initial=?,
            last_name=?,
            department=?,
            role=?
        WHERE id=?
        AND role='Chairperson'
    `;

  db.query(
    sql,
    [first_name, middle_initial, last_name, department, role, req.params.id],
    (err) => {
      if (err) {
        return res.status(500).json({ error: err });
      }

      res.json({ success: true });
    },
  );
});

app.delete("/api/chairpersons/:id/delete-avatar", isLoggedIn, (req, res) => {
  if (req.session.user.department !== "RD") {
    return res.status(403).json({
      error: "Access denied.",
    });
  }
  db.query(
    `UPDATE users
         SET profile_pic='defaultavatar.png'
         WHERE id=?
         AND role='Chairperson'`,

    [req.params.id],

    (err) => {
      if (err) {
        return res.status(500).json({ error: err });
      }

      res.json({ success: true });
    },
  );
});

app.get("/chairperson/announcements", isLoggedIn, (req, res) => {
  const userDepartment = req.session.user.department;

  let sql = `
        SELECT
            a.id,
            a.message,
            a.department,
            a.created_at,
            u.first_name,
            u.last_name,
            u.profile_pic
        FROM announcements a
        JOIN users u
            ON a.author_id = u.id
    `;

  const params = [];

  // RD sees all departments
  if (userDepartment !== "RD") {
    sql += ` WHERE a.department = ? `;
    params.push(userDepartment);
  }

  sql += ` ORDER BY a.created_at DESC`;

  db.query(sql, params, (err, results) => {
    if (err) return res.json([]);

    res.json(results);
  });
});

app.post("/chairperson/create-announcement", isLoggedIn, (req, res) => {
  const { message, department } = req.body;

  const userDepartment = req.session.user.department;

  // Department Chairpersons can only post to their own department
  if (userDepartment !== "RD" && department !== userDepartment) {
    return res.status(403).json({
      success: false,
      message: "Access denied.",
    });
  }

  const sql = `
        INSERT INTO announcements
        (message, department, author_id)
        VALUES (?, ?, ?)
    `;

  db.query(sql, [message, department, req.session.user.id], (err) => {
    if (err) {
      return res.json({ success: false });
    }

    res.json({ success: true });
  });
});

app.post("/chairperson/delete-announcement", isLoggedIn, (req, res) => {
  const { id } = req.body;

  const userDepartment = req.session.user.department;

  let sql;
  let params;

  if (userDepartment === "RD") {
    sql = `
            DELETE FROM announcements
            WHERE id = ?
        `;

    params = [id];
  } else {
    sql = `
            DELETE FROM announcements
            WHERE id = ?
            AND department = ?
        `;

    params = [id, userDepartment];
  }

  db.query(sql, params, (err, result) => {
    if (err) return res.json({ success: false });

    if (result.affectedRows === 0) {
      return res.json({
        success: false,
        message: "Access denied.",
      });
    }

    res.json({ success: true });
  });
});

app.post("/chairperson/edit-announcement", isLoggedIn, (req, res) => {
  const { id, message, department } = req.body;

  const userDepartment = req.session.user.department;

  // Department Chairpersons cannot move announcements to another department
  if (userDepartment !== "RD" && department !== userDepartment) {
    return res.status(403).json({
      success: false,
      message: "Access denied.",
    });
  }

  let sql;
  let params;

  if (userDepartment === "RD") {
    sql = `
            UPDATE announcements
            SET message = ?, department = ?
            WHERE id = ?
        `;

    params = [message, department, id];
  } else {
    sql = `
            UPDATE announcements
            SET message = ?, department = ?
            WHERE id = ?
            AND department = ?
        `;

    params = [message, department, id, userDepartment];
  }

  db.query(sql, params, (err, result) => {
    if (err) return res.json({ success: false });

    if (result.affectedRows === 0) {
      return res.json({
        success: false,
        message: "Access denied.",
      });
    }

    res.json({ success: true });
  });
});

app.get("/chairpersonannouncementedit.html", isLoggedIn, (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "chairpersonannouncementedit.html"),
  );
});

app.get("/chairperson/announcement/:id", isLoggedIn, (req, res) => {
  const userDepartment = req.session.user.department;

  let sql;
  let params;

  if (userDepartment === "RD") {
    sql = `
            SELECT *
            FROM announcements
            WHERE id = ?
        `;

    params = [req.params.id];
  } else {
    sql = `
            SELECT *
            FROM announcements
            WHERE id = ?
            AND department = ?
        `;

    params = [req.params.id, userDepartment];
  }

  db.query(sql, params, (err, result) => {
    if (err || result.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Access denied.",
      });
    }

    res.json(result[0]);
  });
});

app.get("/panelist/announcements", isLoggedIn, (req, res) => {
  const userDept = req.session.user.department;
  const currentUser = req.session.user.id;

  const sql = `
        SELECT
            a.id,
            a.message,
            a.department,
            a.created_at,
            a.author_id,
            u.first_name,
            u.last_name,
            u.profile_pic,

            CASE
                WHEN a.author_id = ? THEN 1
                ELSE 0
            END AS can_edit

        FROM announcements a
        JOIN users u
            ON a.author_id = u.id

        WHERE a.department = ?

        ORDER BY a.created_at DESC
    `;

  db.query(sql, [currentUser, userDept], (err, results) => {
    if (err) return res.json([]);

    res.json(results);
  });
});

app.get("/student/announcements", isLoggedIn, (req, res) => {
  const userDept = req.session.user.department;

  const sql = `
        SELECT 
            a.id,
            a.message,
            a.department,
            a.created_at,
            u.first_name,
            u.last_name,
            u.profile_pic
        FROM announcements a
        JOIN users u ON a.author_id = u.id
        WHERE a.department = ?
        ORDER BY a.created_at DESC
    `;

  db.query(sql, [userDept], (err, results) => {
    if (err) return res.json([]);
    res.json(results);
  });
});

app.put("/panelist/announcements/:id", isLoggedIn, (req, res) => {
  const { message } = req.body;

  db.query(
    "SELECT author_id FROM announcements WHERE id=?",
    [req.params.id],
    (err, rows) => {
      if (err) return res.status(500).json({ success: false });

      if (!rows.length) return res.status(404).json({ success: false });

      if (rows[0].author_id !== req.session.user.id) {
        return res.status(403).json({
          success: false,
          message: "You can only edit your own announcement.",
        });
      }

      db.query(
        `UPDATE announcements
                 SET message=?
                 WHERE id=?`,
        [message, req.params.id],
        (err2) => {
          if (err2) return res.json({ success: false });

          res.json({ success: true });
        },
      );
    },
  );
});

app.put("/panelist/announcements/:id", isLoggedIn, (req, res) => {
  const { message } = req.body;

  const sql = `
        UPDATE announcements
        SET message = ?
        WHERE id = ?
    `;

  db.query(sql, [message, req.params.id], (err) => {
    if (err) {
      return res.json({ success: false });
    }

    res.json({ success: true });
  });
});

app.post("/panelist/create-announcement", isLoggedIn, (req, res) => {
  const { message } = req.body;
  const department = req.session.user.department;

  const sql = `
        INSERT INTO announcements (message, department, author_id)
        VALUES (?, ?, ?)
    `;

  db.query(sql, [message, department, req.session.user.id], (err) => {
    if (err) {
      console.log(err);
      return res.json({ success: false });
    }

    res.json({ success: true });
  });
});

app.post("/panelist/delete-announcement", isLoggedIn, (req, res) => {
  const { id } = req.body;

  db.query(
    "SELECT author_id FROM announcements WHERE id=?",
    [id],
    (err, rows) => {
      if (err) return res.status(500).json({ success: false });

      if (!rows.length) return res.status(404).json({ success: false });

      if (rows[0].author_id !== req.session.user.id) {
        return res.status(403).json({
          success: false,
          message: "You can only delete your own announcement.",
        });
      }

      db.query("DELETE FROM announcements WHERE id=?", [id], (err2) => {
        if (err2) return res.json({ success: false });

        res.json({ success: true });
      });
    },
  );
});

// ======================
// TEMPLATE
// ======================

const templateStorage = multer.diskStorage({

    destination: function (
        req,
        file,
        cb
    ) {

        cb(
            null,
            path.join(
                __dirname,
                "uploads",
                "template"
            )
        );

    },


    filename: function (
        req,
        file,
        cb
    ) {

        const safeOriginalName =
            path.basename(
                file.originalname
            );


        const storedFileName =
            `${Date.now()}-${safeOriginalName}`;


        cb(
            null,
            storedFileName
        );

    }

});


const uploadTemplate =
    multer({

        storage:
            templateStorage,

        limits: {

            fileSize:
                50 *
                1024 *
                1024

        }

    });
function handleTemplateUpload(
    req,
    res,
    next
) {

    uploadTemplate.single(
        "template_file"
    )(
        req,
        res,
        function (error) {

            if (error) {

                console.error(
                    "TEMPLATE UPLOAD ERROR:",
                    error
                );


                if (
                    error.code ===
                    "LIMIT_FILE_SIZE"
                ) {

                    return res
                        .status(400)
                        .json({
                            success:
                                false,

                            message:
                                "Template file must not exceed 50 MB."
                        });

                }


                return res
                    .status(400)
                    .json({
                        success:
                            false,

                        message:
                            error.message ||
                            "Invalid template file."
                    });

            }


            next();

        }
    );

}
app.post(
  "/template/upload",
  isLoggedIn,
  handleTemplateUpload,
  (req, res) => {
    if (!req.session.user) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    const { title } = req.body;

    const userDepartment = req.session.user.department;

    // RD may choose any department
    const department =
      userDepartment === "RD" ? req.body.department : userDepartment;

 if (!req.file) {

    return res.status(400).json({
        success: false,
        message:
            "Please select a template file."
    });

}


const storedFileName =
    req.file.filename;


const originalFileName =
    path.basename(
        req.file.originalname
    );


const sql = `
    INSERT INTO template
    (
        title,
        department,
        template_date,
        file_name,
        original_file_name,
        uploaded_by
    )

    VALUES
    (
        ?,
        ?,
        NOW(),
        ?,
        ?,
        ?
    )
`;


db.query(
    sql,
    [
        title,
        department,
        storedFileName,
        originalFileName,
        req.session.user.id
    ],
    (err) => {

        if (err) {

            console.error(
                "TEMPLATE UPLOAD DATABASE ERROR:",
                err
            );


            if (
                req.file?.path &&
                fs.existsSync(
                    req.file.path
                )
            ) {

                fs.unlinkSync(
                    req.file.path
                );

            }


            return res.status(500).json({
                success: false,
                message:
                    "Unable to save template."
            });

        }


        return res.json({
            success: true,

            message:
                "Template uploaded successfully.",

            fileName:
                originalFileName
        });

    }
);
  },
);

app.get("/template/list/:department", isLoggedIn, (req, res) => {
  const requestedDepartment = req.params.department;
  const userDepartment = req.session.user.department;

  // Only RD can view every department
  if (userDepartment !== "RD" && requestedDepartment !== userDepartment) {
    return res.status(403).json({
      success: false,
      message: "Access denied.",
    });
  }

  db.query(
    `SELECT
            t.*,
            CONCAT(u.first_name,' ',u.last_name) AS author,
            u.profile_pic AS author_pic,
            CASE
                WHEN t.uploaded_by = ? THEN 1
                ELSE 0
            END AS can_edit
        FROM template t
        LEFT JOIN users u
            ON t.uploaded_by = u.id
        WHERE t.department = ?
        ORDER BY t.created_at DESC`,
    [req.session.user.id, requestedDepartment],
    (err, result) => {
      if (err) return res.status(500).json(err);

      res.json(result);
    },
  );
});

app.get("/template/departments", isLoggedIn, (req, res) => {
  const userDepartment = req.session.user.department;

  const departments = ["SABM", "SIT", "SPHS", "STE", "STHM"];

  let sql = `
        SELECT department, COUNT(*) AS total
        FROM template
    `;

  let params = [];

  if (userDepartment !== "RD") {
    sql += ` WHERE department = ? `;
    params.push(userDepartment);
  }

  sql += ` GROUP BY department`;

  db.query(sql, params, (err, rows) => {
    if (err) {
      console.error(err);
      return res.status(500).json(err);
    }

    let result;

    if (userDepartment === "RD") {
      result = departments.map((dep) => {
        const found = rows.find((r) => r.department === dep);

        return {
          department: dep,
          total: found ? found.total : 0,
        };
      });
    } else {
      const found = rows.find((r) => r.department === userDepartment);

      result = [
        {
          department: userDepartment,
          total: found ? found.total : 0,
        },
      ];
    }

    res.json(result);
  });
});

app.get("/template/:id", isLoggedIn, (req, res) => {
  const userDepartment = req.session.user.department;

  db.query(
    `SELECT *
         FROM template
         WHERE template_id=?`,
    [req.params.id],
    (err, result) => {
      if (err) return res.status(500).json(err);

      if (!result.length)
        return res.status(404).json({
          error: "Not found",
        });

      const template = result[0];

      if (userDepartment !== "RD" && template.department !== userDepartment) {
        return res.status(403).json({
          error: "Access denied.",
        });
      }

      res.json(template);
    },
  );
});

app.post(
  "/template/update/:id",
  isLoggedIn,
  handleTemplateUpload,
  (req, res) => {
    db.query(
      "SELECT department FROM template WHERE template_id=?",
      [req.params.id],
      (err, rows) => {
        if (err) return res.status(500).json(err);

        if (!rows.length)
          return res.status(404).json({
            success: false,
          });

        const templateDepartment = rows[0].department;
        const userDepartment = req.session.user.department;

        if (userDepartment !== "RD" && templateDepartment !== userDepartment) {
          return res.status(403).json({
            success: false,
            message: "You cannot edit this template.",
          });
        }

        const { title } = req.body;

        let sql;
        let params;

        if (
    req.file
) {

    const originalFileName =
        path.basename(
            req.file.originalname
        );


    sql = `
        UPDATE template

        SET
            title = ?,
            template_date = NOW(),
            file_name = ?,
            original_file_name = ?

        WHERE template_id = ?
    `;


    params = [
        title,
        req.file.filename,
        originalFileName,
        req.params.id
    ];

}

else {

    sql = `
        UPDATE template

        SET
            title = ?,
            template_date = NOW()

        WHERE template_id = ?
    `;


    params = [
        title,
        req.params.id
    ];

}

        db.query(sql, params, (err2) => {
          if (err2) return res.status(500).json(err2);

          res.json({
            success: true,
          });
        });
      },
    );
  },
);

app.delete("/template/delete/:id", isLoggedIn, (req, res) => {
  db.query(
    `SELECT department, file_name
         FROM template
         WHERE template_id=?`,
    [req.params.id],
    (err, result) => {
      if (err) return res.status(500).json(err);

      if (!result.length)
        return res.status(404).json({
          success: false,
          message: "Template not found.",
        });

      const templateDepartment = result[0].department;
      const userDepartment = req.session.user.department;

      // RD can delete all templates
      // Department Chairpersons can only delete templates in their own department
      if (userDepartment !== "RD" && templateDepartment !== userDepartment) {
        return res.status(403).json({
          success: false,
          message: "You cannot delete this template.",
        });
      }

      const file = result[0].file_name;

      if (file) {
        const filePath = path.join(__dirname, "uploads/template", file);

        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }

      db.query(
        `DELETE FROM template WHERE template_id=?`,
        [req.params.id],
        (err2) => {
          if (err2) return res.status(500).json(err2);

          res.json({
            success: true,
          });
        },
      );
    },
  );
});

// ======================
// ARCHIVE
// ======================

const archiveStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    const dir = path.join(__dirname, "uploads", "archive");
    cb(null, dir);
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + "-" + file.originalname);
  },
});

const uploadArchive =
    multer({

        storage:
            archiveStorage,

        limits: {

            fileSize:
                100 *
                1024 *
                1024

        }

    });
function handleArchiveUpload(
    req,
    res,
    next
) {

    uploadArchive.single(
        "archive_file"
    )(
        req,
        res,
        function (error) {

            if (error) {

                console.error(
                    "ARCHIVE UPLOAD ERROR:",
                    error
                );


                if (
                    error.code ===
                    "LIMIT_FILE_SIZE"
                ) {

                    return res
                        .status(400)
                        .json({
                            success:
                                false,

                            message:
                                "The manuscript file must not exceed 100 MB."
                        });

                }


                return res
                    .status(400)
                    .json({
                        success:
                            false,

                        message:
                            error.message ||
                            "Invalid archive file."
                    });

            }


            next();

        }
    );

}
app.post(
    "/archive/upload",
    isLoggedIn,
    handleArchiveUpload,
    (req, res) => {

        if (!req.file) {

            return res.status(400).json({
                success: false,
                message: "No file uploaded"
            });

        }


        const {
            title,
            student_names,
            department,
            year
        } = req.body;


        const userDepartment =
            req.session.user.department;


        if (
            userDepartment !== "RD" &&
            department !== userDepartment
        ) {

            return res.status(403).json({
                success: false,
                message: "Access denied."
            });

        }


        const fileName =
            req.file.filename;


        const sql = `
            INSERT INTO archive
            (
                title,
                student_names,
                department,
                year,
                archive_date,
                file_name,
                uploaded_by
            )
            VALUES (?, ?, ?, ?, NOW(), ?, ?)
        `;


        db.query(
            sql,
            [
                title,
                student_names,
                department,
                year,
                fileName,
                req.session.user.id
            ],
            (err) => {

                if (err) {

                    console.error(
                        "ARCHIVE INSERT ERROR:",
                        err
                    );


                    return res.status(500).json({
                        success: false,
                        message:
                            "Failed to upload archive."
                    });

                }


                res.json({
                    success: true
                });

            }
        );

    }
);

app.get("/archive", (req, res) => {
  const department = req.query.department;

  db.query(
    `SELECT * FROM archive WHERE department=? ORDER BY created_at DESC`,
    [department],
    (err, result) => {
      if (err) return res.status(500).json(err);

      res.json(result);
    },
  );
});

app.get("/archive/departments", (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({
      error: "Not logged in",
    });
  }

  const userDepartment = req.session.user.department;

  console.log("Archive department:", userDepartment);

  let sql = `
        SELECT
            d.department,
            COUNT(a.archive_id) AS total
        FROM (
            SELECT 'SABM' AS department
            UNION ALL SELECT 'SIT'
            UNION ALL SELECT 'SPHS'
            UNION ALL SELECT 'STE'
            UNION ALL SELECT 'STHM'
        ) d
        LEFT JOIN archive a
            ON a.department = d.department
    `;

  const params = [];

  // RD can see all departments
  // Other chairpersons only see their own department
  if (userDepartment !== "RD") {
    sql += `
            WHERE d.department = ?
        `;
    params.push(userDepartment);
  }

  sql += `
        GROUP BY d.department
        ORDER BY FIELD(
            d.department,
            'SABM',
            'SIT',
            'SPHS',
            'STE',
            'STHM'
        )
    `;

  db.query(sql, params, (err, result) => {
    if (err) {
      console.error("Error loading archive departments:", err);

      return res.status(500).json({
        error: "Failed to load archive departments",
      });
    }

    console.log("Archive department results:", result);

    res.json(result);
  });
});

app.get(
  "/archive/list/:department",
  isLoggedIn,
  (req, res) => {

    const requestedDepartment =
      req.params.department;

    const userDepartment =
      req.session.user.department;

    const userId =
      req.session.user.id;


    if (
      !requestedDepartment ||
      requestedDepartment === "null" ||
      requestedDepartment === "undefined"
    ) {

      return res.json([]);

    }


    // Only RD can access every department
    if (
      userDepartment !== "RD" &&
      requestedDepartment !== userDepartment
    ) {

      return res.status(403).json({
        message: "Access denied."
      });

    }


    const sql = `
      SELECT
        a.*,

        CASE
          WHEN ab.archive_id IS NOT NULL
            THEN 1
          ELSE 0
        END AS is_bookmarked

      FROM archive a

      LEFT JOIN archive_bookmarks ab
        ON ab.archive_id = a.archive_id
        AND ab.user_id = ?

      WHERE
        a.department = ?

      ORDER BY
        is_bookmarked DESC,
        a.created_at DESC
    `;


    db.query(
      sql,
      [
        userId,
        requestedDepartment
      ],
      (err, result) => {

        if (err) {

          console.error(
            "ARCHIVE LIST ERROR:",
            err
          );

          return res.status(500).json({
            success: false,
            message:
              "Failed to load repository."
          });

        }


        res.json(result);

      }
    );

  }
);

// ============================================================
// STUDENT - ADD ARCHIVE BOOKMARK
// ============================================================

app.post(
  "/student/archive-bookmarks/:archiveId",
  isLoggedIn,
  (req, res) => {

    const user =
      req.session.user;

    const archiveId =
      Number(req.params.archiveId);


    if (
      !user ||
      user.role !== "Student"
    ) {

      return res.status(403).json({
        success: false,
        message:
          "Only students can bookmark repository files."
      });

    }


    if (
      !Number.isInteger(archiveId) ||
      archiveId <= 0
    ) {

      return res.status(400).json({
        success: false,
        message:
          "Invalid archive ID."
      });

    }


    // Make sure the archive belongs
    // to the student's department
    const checkSql = `
      SELECT
        archive_id

      FROM archive

      WHERE
        archive_id = ?
        AND department = ?

      LIMIT 1
    `;


    db.query(
      checkSql,
      [
        archiveId,
        user.department
      ],
      (checkError, checkResult) => {

        if (checkError) {

          console.error(
            "ARCHIVE BOOKMARK CHECK ERROR:",
            checkError
          );

          return res.status(500).json({
            success: false,
            message:
              "Failed to verify repository file."
          });

        }


        if (
          checkResult.length === 0
        ) {

          return res.status(404).json({
            success: false,
            message:
              "Repository file not found."
          });

        }


        const insertSql = `
          INSERT IGNORE INTO archive_bookmarks
          (
            user_id,
            archive_id
          )
          VALUES (?, ?)
        `;


        db.query(
          insertSql,
          [
            user.id,
            archiveId
          ],
          (insertError) => {

            if (insertError) {

              console.error(
                "ADD ARCHIVE BOOKMARK ERROR:",
                insertError
              );

              return res.status(500).json({
                success: false,
                message:
                  "Failed to save bookmark."
              });

            }


            return res.json({
              success: true,
              bookmarked: true
            });

          }
        );

      }
    );

  }
);


// ============================================================
// STUDENT - REMOVE ARCHIVE BOOKMARK
// ============================================================

app.delete(
  "/student/archive-bookmarks/:archiveId",
  isLoggedIn,
  (req, res) => {

    const user =
      req.session.user;

    const archiveId =
      Number(req.params.archiveId);


    if (
      !user ||
      user.role !== "Student"
    ) {

      return res.status(403).json({
        success: false,
        message:
          "Only students can manage repository bookmarks."
      });

    }


    if (
      !Number.isInteger(archiveId) ||
      archiveId <= 0
    ) {

      return res.status(400).json({
        success: false,
        message:
          "Invalid archive ID."
      });

    }


    const sql = `
      DELETE FROM archive_bookmarks

      WHERE
        user_id = ?
        AND archive_id = ?
    `;


    db.query(
      sql,
      [
        user.id,
        archiveId
      ],
      (error) => {

        if (error) {

          console.error(
            "REMOVE ARCHIVE BOOKMARK ERROR:",
            error
          );

          return res.status(500).json({
            success: false,
            message:
              "Failed to remove bookmark."
          });

        }


        return res.json({
          success: true,
          bookmarked: false
        });

      }
    );

  }
);

app.get("/archive/:id", (req, res) => {
  const userDepartment = req.session.user.department;

  let sql;
  let params;

  if (userDepartment === "RD") {
    sql = `SELECT * FROM archive WHERE archive_id = ?`;
    params = [req.params.id];
  } else {
    sql = `
            SELECT *
            FROM archive
            WHERE archive_id = ?
            AND department = ?
        `;

    params = [req.params.id, userDepartment];
  }

  db.query(sql, params, (err, result) => {
    if (err) return res.status(500).json(err);

    if (!result.length) {
      return res.status(403).json({
        message: "Access denied.",
      });
    }

    res.json(result[0]);
  });
});

app.post(
    "/archive/update/:id",
    isLoggedIn,
    handleArchiveUpload,
  (req, res) => {
    const { title, student_names, year } = req.body;

    const archiveId = req.params.id;
    const userDepartment = req.session.user.department;

    // Check if the user is allowed to edit this archive
    let checkSql;
    let checkParams;

    if (userDepartment === "RD") {
      checkSql = `
                SELECT archive_id
                FROM archive
                WHERE archive_id = ?
            `;
      checkParams = [archiveId];
    } else {
      checkSql = `
                SELECT archive_id
                FROM archive
                WHERE archive_id = ?
                AND department = ?
            `;
      checkParams = [archiveId, userDepartment];
    }

    db.query(checkSql, checkParams, (err, result) => {
      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      if (result.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Access denied.",
        });
      }

      // User is allowed, continue updating
      if (req.file) {

    db.query(
        `
            UPDATE archive
            SET
                title = ?,
                student_names = ?,
                year = ?,
                file_name = ?
            WHERE archive_id = ?
        `,
        [
            title,
            student_names,
            year,
            req.file.filename,
            archiveId
        ],
        callback
    );

}
else {

    db.query(
        `
            UPDATE archive
            SET
                title = ?,
                student_names = ?,
                year = ?
            WHERE archive_id = ?
        `,
        [
            title,
            student_names,
            year,
            archiveId
        ],
        callback
    );

}
    });

    function callback(err) {
      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json({
        success: true,
      });
    }
  },
);

app.delete("/archive/delete/:id", (req, res) => {
  const userDepartment = req.session.user.department;

  let sql;
  let params;

  if (userDepartment === "RD") {
    sql = `
            SELECT file_name
            FROM archive
            WHERE archive_id = ?
        `;

    params = [req.params.id];
  } else {
    sql = `
            SELECT file_name
            FROM archive
            WHERE archive_id = ?
            AND department = ?
        `;

    params = [req.params.id, userDepartment];
  }

  db.query(sql, params, (err, result) => {
    if (err) return res.status(500).json(err);

    if (!result.length) {
      return res.status(403).json({
        success: false,
        message: "Access denied.",
      });
    }

    const file = result[0].file_name;
    const filePath = path.join(__dirname, "uploads/archive", file);

    try {
      if (file && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (e) {
      console.log(e);
    }

    db.query(
      `DELETE FROM archive WHERE archive_id = ?`,
      [req.params.id],
      (err2) => {
        if (err2) return res.status(500).json(err2);

        res.json({
          success: true,
        });
      },
    );
  });
});
// ============================================================
// OLD DASHBOARD URLS
// REDIRECT THEM TO SESSION URL
// ============================================================

app.get(
    "/chairpersondb",
    isLoggedIn,
    (req, res) => {

        if (
            req.session.user.role !==
            "Chairperson"
        ) {

            return res
                .status(403)
                .send(
                    "Access denied."
                );

        }


        const token =
            ensureUrlSessionToken(req);


        return res.redirect(
            `/app/chairpersondb/${token}`
        );

    }
);


app.get(
    "/panelistdb",
    isLoggedIn,
    (req, res) => {

        if (
            req.session.user.role !==
            "Panelist"
        ) {

            return res
                .status(403)
                .send(
                    "Access denied."
                );

        }


        const token =
            ensureUrlSessionToken(req);


        return res.redirect(
            `/app/panelistdb/${token}`
        );

    }
);


app.get(
    "/studentdb",
    isLoggedIn,
    (req, res) => {

        if (
            req.session.user.role !==
            "Student"
        ) {

            return res
                .status(403)
                .send(
                    "Access denied."
                );

        }


        const token =
            ensureUrlSessionToken(req);


        return res.redirect(
            `/app/studentdb/${token}`
        );

    }
);

// ======================
// CHAIRPERSON APPROVAL
// ======================
app.get("/chairperson/pending-panelists", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Chairperson") {
    return res.send("Access denied");
  }

  let sql;
  let params = [];

  if (req.session.user.department === "RD") {
    sql = `
        SELECT
            id,
            first_name,
            last_name,
            email,
            department,
            year_level,
            block
        FROM users
        WHERE role='Panelist'
        AND status='pending'
    `;
  } else {
    sql = `
        SELECT
            id,
            first_name,
            last_name,
            email,
            department,
            year_level,
            block
        FROM users
        WHERE role='Panelist'
        AND status='pending'
        AND department=?
    `;

    params = [req.session.user.department];
  }

  db.query(sql, params, (err, results) => {
    if (err) {
      console.log(err);
      return res.json([]);
    }

    res.json({
      currentDepartment: req.session.user.department,
      panelists: results,
    });
  });
});

app.post("/chairperson/approve-user-action", isLoggedIn, (req, res) => {
  console.log("===== APPROVE USER =====");
  console.log("Session:", req.session.user);
  console.log("Body:", req.body);

  if (!req.session.user) {
    return res.status(401).json({
      success: false,
      message: "No session",
    });
  }

  if (req.session.user.role !== "Chairperson") {
    return res.status(403).json({
      success: false,
    });
  }

  const { userId, action } = req.body;

  const status = action === "approve" ? "approved" : "declined";

  // RD can manage everyone
  if (req.session.user.department === "RD") {
    db.query(
      "UPDATE users SET status=? WHERE id=?",
      [status, userId],
      (err) => {
        if (err) {
          console.error(err);
          return res.status(500).json({
            success: false,
            error: err.message,
          });
        }

        return res.json({ success: true });
      },
    );
  } else {
    // Other Chairpersons can only manage their own department
    db.query(
      "SELECT department FROM users WHERE id=?",
      [userId],
      (err, result) => {
        if (err || result.length === 0) {
          return res.json({ success: false });
        }

        if (result[0].department !== req.session.user.department) {
          return res.status(403).json({
            success: false,
            message: "You cannot manage another department.",
          });
        }

        db.query(
          "UPDATE users SET status=? WHERE id=?",
          [status, userId],
          (err) => {
            if (err) {
              console.error(err);
              return res.status(500).json({
                success: false,
                error: err.message,
              });
            }

            return res.json({ success: true });
          },
        );
      },
    );
  }
});

app.get("/chairperson/declined-panelists", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Chairperson") {
    return res.send("Access denied");
  }

  const sql = `
        SELECT
            id,
            first_name,
            last_name,
            email,
            department
        FROM users
        WHERE role = 'Panelist'
        AND status = 'declined'
    `;

  db.query(sql, (err, results) => {
    if (err) {
      console.log(err);
      return res.json([]);
    }

    res.json({
      currentDepartment: req.session.user.department,
      panelists: results,
    });
  });
});
app.post("/chairperson/declined-user-action", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Chairperson") {
    return res.json({ success: false });
  }

  const { userId, action } = req.body;

  if (action === "approve") {
    const sql = `
            UPDATE users
            SET status = 'approved'
            WHERE id = ?
        `;

    db.query(sql, [userId], (err) => {
      if (err) {
        console.log(err);
        return res.json({ success: false });
      }

      res.json({ success: true });
    });
  } else if (action === "delete") {
    const sql = `
            DELETE FROM users
            WHERE id = ?
        `;

    db.query(sql, [userId], (err) => {
      if (err) {
        console.log(err);
        return res.json({ success: false });
      }

      res.json({ success: true });
    });
  } else {
    res.json({ success: false });
  }
});

//======================
//CHAIRPERSON PROFILE
//======================
app.get("/chairperson/profile-data", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Chairperson") {
    return res.status(403).json({
      status: "error",
      message: "Access denied",
    });
  }

  const sql = `
        SELECT id,
               first_name,
               middle_initial,
               last_name,
               department,
               role,
               profile_pic
        FROM users
        WHERE id = ?
    `;

  db.query(sql, [req.session.user.id], (err, results) => {
    if (err) {
      console.error("CHAIRPERSON PROFILE ERROR:", err);

      return res.status(500).json({
        status: "error",
        message: "Database error",
      });
    }

    if (results.length === 0) {
      return res.status(404).json({
        status: "error",
        message: "Chairperson account not found",
      });
    }

    res.json(results[0]);
  });
});

app.post("/Chairperson/update-profile", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Chairperson") {
    return res.send("Access denied");
  }

  const { first_name, middle_initial, last_name, department } = req.body;

  const sql = `
        UPDATE users
        SET first_name=?,
            middle_initial=?,
            last_name=?,
            department=?
        WHERE id=?
    `;

  db.query(
    sql,
    [first_name, middle_initial, last_name, department, req.session.user.id],
    (err) => {
      if (err) {
        return res.json({
          status: "error",
          message: "Update failed",
        });
      }

      res.json({
        status: "success",
        message: "Profile updated successfully",
      });
    },
  );
});

//Chairperson profile picture

const avatarStorage = multer.memoryStorage();

const upload = multer({
  storage: avatarStorage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "image/jpeg" || file.mimetype === "image/png") {
      cb(null, true);
    } else {
      cb(new Error("Only PNG and JPG images are allowed."));
    }
  },
});

app.post(
  "/chairperson/upload-avatar",
  isLoggedIn,
  upload.single("avatar"),
  async (req, res) => {
    if (!req.file) {
      return res.json({
        status: "error",
        message: "Please select a profile picture.",
      });
    }

    const filename = `avatar-${req.session.user.id}-${Date.now()}.png`;
    const filepath = path.join(__dirname, "public", "uploads", filename);

    try {
      await sharp(req.file.buffer)
        .resize(300, 300, {
          fit: "cover",
        })
        .png()
        .toFile(filepath);

      const sql = "UPDATE users SET profile_pic=? WHERE id=?";

      db.query(sql, [filename, req.session.user.id], (err) => {
        if (err) {
          return res.json({
            status: "error",
            message: "Unable to save your profile picture.",
          });
        }

        res.json({
          status: "success",
          message: "Profile picture updated",
          filename,
        });
      });
    } catch (err) {
      console.error(err);

      res.json({
        status: "error",
        message: "The selected image could not be processed.",
      });
    }
  },
);

// ======================
// PANELIST PROFILE
// ======================

// ======================
// PANELIST PROFILE
// ======================

app.get("/panelist/profile-data", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Panelist") {
    return res.status(403).json({
      status: "error",
      message: "Access denied",
    });
  }

  const sql = `
    SELECT
        id,
        first_name,
        middle_initial,
        last_name,
        department,
        role,
        profile_pic
    FROM users
    WHERE id = ?
  `;

  db.query(
    sql,
    [req.session.user.id],
    (err, results) => {

      if (err) {
        console.error(
          "PANELIST PROFILE ERROR:",
          err
        );

        return res.status(500).json({
          status: "error",
          message: "Database error",
        });
      }


      if (results.length === 0) {
        return res.status(404).json({
          status: "error",
          message:
            "Panelist account not found",
        });
      }


      res.json(
        results[0]
      );
    }
  );
});

app.post("/panelist/update-profile", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Panelist") {
    return res.send("Access denied");
  }

  const { first_name, middle_initial, last_name } = req.body;

  const sql = `
        UPDATE users
        SET first_name=?,
            middle_initial=?,
            last_name=?
        WHERE id=?
    `;

  db.query(
    sql,
    [first_name, middle_initial, last_name, req.session.user.id],
    (err) => {
      if (err) {
        console.error(err);
        return res.json({
          status: "error",
          message: "Update failed",
        });
      }

      res.json({
        status: "success",
        message: "Profile updated successfully",
      });
    },
  );
});

//======================
// PANELIST AVATAR UPLOAD
//======================

app.post(
  "/panelist/upload-avatar",
  isLoggedIn,
  upload.single("avatar"),
  async (req, res) => {
    if (req.session.user.role !== "Panelist") {
      return res.status(403).json({
        status: "error",
        message: "Access denied",
      });
    }

    if (!req.file) {
      return res.json({
        status: "error",
        message: "No file uploaded",
      });
    }

    const filename = `panelist-${req.session.user.id}-${Date.now()}.png`;
    const filepath = path.join(__dirname, "public", "uploads", filename);

    try {
      await sharp(req.file.buffer).resize(300, 300).png().toFile(filepath);

      const sql = `
                UPDATE users 
                SET profile_pic = ? 
                WHERE id = ?
            `;

      db.query(sql, [filename, req.session.user.id], (err) => {
        if (err) {
          return res.json({
            status: "error",
            message: "Database update failed",
          });
        }

        res.json({
          status: "success",
          message: "Profile picture updated",
          filename,
        });
      });
    } catch (err) {
      console.error(err);

      res.json({
        status: "error",
        message: "Image processing failed",
      });
    }
  },
);

// ======================
// STUDENT PROFILE
// ======================

app.post("/student/update-profile", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Student") {
    return res.send("Access denied");
  }

  const { first_name, middle_initial, last_name, year_level, block } = req.body;

  const sql = `
        UPDATE users
        SET
            first_name = ?,
            middle_initial = ?,
            last_name = ?,
            year_level = ?,
            block = ?
        WHERE id = ?
    `;

  db.query(
    sql,
    [
      first_name,
      middle_initial,
      last_name,
      year_level,
      block,
      req.session.user.id,
    ],
    (err) => {
      if (err) {
        return res.json({
          status: "error",
          message: "Update failed",
        });
      }

      res.json({
        status: "success",
        message: "Profile updated successfully",
      });
    },
  );
});

app.get("/student/profile-data", isLoggedIn, (req, res) => {
  if (req.session.user.role !== "Student") {
    return res.send("Access denied");
  }

  const sql = `
    SELECT
        id,
        first_name,
        middle_initial,
        last_name,
        department,
        year_level,
        block,
        profile_pic
    FROM users
    WHERE id = ?
`;

  db.query(sql, [req.session.user.id], (err, results) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        error: "Database error",
      });
    }

    if (results.length === 0) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    res.json(results[0]);
  });
});

//======================
// STUDENT PROFILE PHOTO
//======================

app.post(
  "/student/upload-avatar",
  isLoggedIn,
  upload.single("avatar"),
  async (req, res) => {
    if (!req.file) {
      return res.json({
        status: "error",
        message: "No file uploaded",
      });
    }

    const filename = `avatar-${req.session.user.id}-${Date.now()}.png`;

    const filepath = path.join(__dirname, "public", "uploads", filename);

    try {
      await sharp(req.file.buffer)
        .resize(300, 300, {
          fit: "cover",
        })
        .png()
        .toFile(filepath);

      const sql = "UPDATE users SET profile_pic=? WHERE id=?";

      db.query(sql, [filename, req.session.user.id], (err) => {
        if (err) {
          return res.json({
            status: "error",
            message: "Database update failed",
          });
        }

        res.json({
          status: "success",
          message: "Profile picture updated",
          filename,
        });
      });
    } catch (err) {
      console.error(err);

      res.json({
        status: "error",
        message: "Image processing failed",
      });
    }
  },
);

// ============================================================
// VERIFY REGISTRATION EMAIL
// ============================================================

app.post("/verifyemailreg", async (req, res) => {
  try {
    const emailCode = String(req.body?.email_code || "").trim();

    const email = req.session?.pendingRegistrationEmail;

    const user = req.session?.pendingRegistration;

    // ==========================================
    // CHECK SESSION
    // ==========================================

    if (!email || !user) {
      return res.status(401).json({
        status: "error",

        message: "Registration session expired. Please register again.",
      });
    }

    if (user.email !== email) {
      return res.status(401).json({
        status: "error",

        message: "Invalid registration session.",
      });
    }

    // ==========================================
    // CHECK EXPIRATION
    // ==========================================

    if (!user.otpExpiresAt || Date.now() >= Number(user.otpExpiresAt)) {
      return res.status(400).json({
        status: "error",

        message: "Verification code expired",
      });
    }

    // ==========================================
    // CHECK OTP
    // ==========================================

    if (emailCode !== String(user.otp)) {
      return res.status(400).json({
        status: "error",

        message: "Invalid verification code",
      });
    }

    // ==========================================
    // CHECK EMAIL AGAIN
    // ==========================================

    const [existingUsers] = await db.promise().query(
      `
                    SELECT id
                    FROM users
                    WHERE email = ?
                    LIMIT 1
                    `,
      [user.email],
    );

    if (existingUsers.length > 0) {
      delete req.session.pendingRegistrationEmail;

      delete req.session.pendingRegistration;

      await new Promise((resolve) => {
        req.session.save(() => resolve());
      });

      return res.status(409).json({
        status: "error",

        message: "Email already registered",
      });
    }

    // ==========================================
    // HASH PASSWORD
    // ==========================================

    const hashedPassword = await bcrypt.hash(user.password, 10);

    // ==========================================
    // CREATE USER
    // ==========================================

    await db.promise().query(
      `
                INSERT INTO users
                (
                    first_name,
                    middle_initial,
                    last_name,
                    email,
                    department,
                    role,
                    year_level,
                    block,
                    password,
                    status,
                    profile_pic
                )

                VALUES
                (
                    ?,
                    ?,
                    ?,
                    ?,
                    ?,
                    ?,
                    ?,
                    ?,
                    ?,
                    ?,
                    ?
                )
                `,
      [
        user.first_name,
        user.middle_initial,
        user.last_name,
        user.email,
        user.department,
        user.role,
        user.year_level,
        user.block,
        hashedPassword,
        user.status,
        user.profile_pic || "defaultavatar.png",
      ],
    );

    const accountStatus = user.status;

    // ==========================================
    // CLEAN VERIFICATION SESSION
    // ==========================================

    delete req.session.pendingRegistrationEmail;

    delete req.session.pendingRegistration;

    delete pendingUsers[email];

    await new Promise((resolve, reject) => {
      req.session.save((sessionError) => {
        if (sessionError) {
          return reject(sessionError);
        }

        resolve();
      });
    });

    // ==========================================
    // SUCCESS
    // ==========================================

    return res.json({
      status: "success",

      message:
        accountStatus === "pending"
          ? "Verified! Waiting for chairperson approval."
          : "Verified! Registration complete.",
    });
  } catch (error) {
    console.error("VERIFY REGISTRATION ERROR:", error);

    return res.status(500).json({
      status: "error",

      message: "Registration verification failed.",
    });
  }
});

// START SERVER
app.listen(3000, () => {
  console.log("Server running on http://localhost:3000");
});
