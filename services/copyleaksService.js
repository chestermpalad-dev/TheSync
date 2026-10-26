const fs = require("fs");

const {
    Copyleaks,
} = require("plagiarism-checker");


const copyleaks =
    new Copyleaks();


let cachedLoginResult = null;

let cachedTokenExpiresAt = 0;


async function getCopyleaksToken() {

    const now =
        Date.now();


    if (
        cachedLoginResult &&
        now < cachedTokenExpiresAt
    ) {

        return cachedLoginResult;

    }


    cachedLoginResult =
        await copyleaks.loginAsync(
            process.env.COPYLEAKS_EMAIL,
            process.env.COPYLEAKS_API_KEY
        );


    /*
     * Reuse for 47 hours.
     * Copyleaks token validity is
     * approximately 48 hours.
     */

    cachedTokenExpiresAt =
        Date.now() +
        (
            47 *
            60 *
            60 *
            1000
        );


    return cachedLoginResult;
}


async function submitManuscriptToCopyleaks({
    filePath,
    fileName,
    scanId,
    groupId,
    action = 0
}) {

    try {

        console.log(
            "COPYLEAKS: Authenticating..."
        );


        const loginResult =
            await getCopyleaksToken();


        console.log(
            "COPYLEAKS: Reading manuscript..."
        );


        const base64File =
            fs.readFileSync(
                filePath,
                {
                    encoding:
                        "base64"
                }
            );


        // ==========================================
        // WEBHOOK BASE URL
        // ==========================================

        const baseUrl =
            String(
                process.env
                    .COPYLEAKS_WEBHOOK_BASE ||
                ""
            )
                .trim()
                .replace(
    /\/+$/,
    ""
);


        if (!baseUrl) {

            throw new Error(
                "COPYLEAKS_WEBHOOK_BASE is missing."
            );

        }


        const webhookUrl =
            `${baseUrl}` +
            `/api/copyleaks/webhook/{STATUS}/${scanId}`;


        // ==========================================
        // VALIDATE GROUP
        // ==========================================

        if (!groupId) {

            throw new Error(
                "groupId is required for Copyleaks scan."
            );

        }


        /*
         * Example:
         *
         * Group 27:
         * ts-g27-*
         *
         * This excludes previous scans belonging
         * to the same research group.
         */
        const sameGroupScanPattern =
            `ts-g${groupId}-*`;


        console.log(
            "COPYLEAKS SCAN SETTINGS:",
            {
                scanId:
                    scanId,

                groupId:
                    groupId,

                fileName:
                    fileName,

                sandbox:
                    process.env
                        .COPYLEAKS_SANDBOX ===
                    "true",

                sameGroupScanPattern:
                    sameGroupScanPattern,

                webhookUrl:
                    webhookUrl
            }
        );

// ==========================================
// BUILD COPYLEAKS SUBMISSION BODY
// ==========================================

const submissionBody = {

    base64:
        base64File,

    filename:
        fileName,

properties: {

    action:
        action,


    // ==================================
    // PLAGIARISM DETECTION QUALITY
    // ==================================

    scanMethodAlgorithm:
        0,

    sensitivityLevel:
        5,

    cheatDetection:
        true,


    // ==================================
    // CONTENT EXCLUSIONS
    // ==================================

    exclude: {

        references:
            true,

        tableOfContents:
            true

    },


    // ==================================
    // HOSTED REPORT
    // ==================================

    includeHtml:
        true,


    // ==================================
    // AI DETECTION
    // ==================================

    aiGeneratedText: {

        detect:
            true,

        sensitivity:
            2,

        explain: {

            enable:
                true

        }

    },


    // ==================================
    // AI SOURCE MATCH
    // ==================================

    aiSourceMatch: {

        enable:
            true

    },


    internalAiSourceMatch: {

        enable:
            true

    },


        // ==================================
        // PDF REPORT
        // ==================================

        pdf: {

            create:
                true,

            reportVersion:
                "latest",

            title:
                "TheSync Similarity and AI Detection Report"

        },


        // ==================================
        // SANDBOX
        // ==================================

        sandbox:
            process.env
                .COPYLEAKS_SANDBOX ===
            "true",


        // ==================================
        // WEBHOOK
        // ==================================

        webhooks: {

            status:
                webhookUrl,

            statusHeaders: [

                [
                    "X-Copyleaks-Webhook-Secret",

                    process.env
                        .COPYLEAKS_WEBHOOK_SECRET
                ]

            ]

        },


        // ==================================
        // PLAGIARISM SOURCES
        // ==================================

        scanning: {

            internet:
                true,

            copyleaksDb: {

                includeMySubmissions:
                    true,

                includeOthersSubmissions:
                    true

            },

            exclude: {

                idPattern:
                    sameGroupScanPattern

            }

        },


        // ==================================
        // INDEXING
        // ==================================

        indexing: {

            copyleaksDb:
                true

        },


        scanTimeZone:
            "Asia/Manila"

    }

};


// ==========================================
// LOG SETTINGS ACTUALLY BEING SENT
// ==========================================

console.log(
    "COPYLEAKS SUBMISSION PROPERTIES:",
    {
        action:
            submissionBody.properties.action,

        sandbox:
            submissionBody.properties.sandbox,

        aiGeneratedText:
            submissionBody.properties
                .aiGeneratedText,

        pdf:
            submissionBody.properties.pdf
    }
);


// ==========================================
// SUBMIT DIRECTLY TO COPYLEAKS API
// ==========================================

console.log(
    "COPYLEAKS: Submitting scan..."
);


console.log(
    "SCAN ID:",
    scanId
);


let response;

try {

    response =
        await fetch(
            `https://api.copyleaks.com/v3/scans/submit/file/${
                encodeURIComponent(scanId)
            }`,
            {
                method:
                    "PUT",

                headers: {

                    Authorization:
                        `Bearer ${loginResult.access_token}`,

                    "Content-Type":
                        "application/json",

                    Accept:
                        "application/json"

                },

                body:
                    JSON.stringify(
                        submissionBody
                    )
            }
        );

}
catch (networkError) {

    const error =
        new Error(
            "The Copyleaks submission request could not be confirmed."
        );

    error.code =
        "COPYLEAKS_SUBMISSION_UNCERTAIN";

    error.definiteFailure =
        false;

    error.originalError =
        networkError;

    throw error;

}


const responseText =
    await response.text();


let responseData =
    {};


try {

    responseData =
        responseText
            ? JSON.parse(
                responseText
            )
            : {};

}
catch {

    responseData = {

        raw:
            responseText

    };

}


if (!response.ok) {

    console.error(
        "COPYLEAKS SUBMISSION ERROR:",
        response.status,
        responseData
    );


    const error =
        new Error(
            responseData?.error?.message ||
            responseData?.message ||
            `Copyleaks submission failed with HTTP ${response.status}.`
        );


    error.httpStatus =
        response.status;

    error.responseData =
        responseData;


    error.definiteFailure =
        response.status >= 400 &&
        response.status < 500;


    error.code =
        error.definiteFailure
            ? "COPYLEAKS_SUBMISSION_REJECTED"
            : "COPYLEAKS_SUBMISSION_UNCERTAIN";


    throw error;

}


console.log(
    "COPYLEAKS SCAN SUBMITTED"
);


return responseData;


    } catch (error) {

        console.error(
            "======================================"
        );


        console.error(
            "COPYLEAKS SUBMISSION FAILED"
        );


        console.error(
            "MESSAGE:",
            error?.message
        );


        console.error(
            "STATUS:",
            error?.response?.status
        );


        console.error(
            "STATUS TEXT:",
            error?.response?.statusText
        );


        console.error(
            "RESPONSE DATA:",
            error?.response?.data
        );


        console.error(
            "ERROR NAME:",
            error?.name
        );


        console.error(
            "ERROR CODE:",
            error?.code
        );


        console.error(
            "======================================"
        );


        throw error;

    }

}

// ==========================================
// EXPORT COPYLEAKS DETAILED RESULTS
// + AI RESULT
// + PDF REPORT
// ==========================================

async function exportCopyleaksDetailedResults({
    scanId,
    exportId,
    resultIds
}) {

    try {

        console.log(
            "COPYLEAKS: Preparing detailed export..."
        );


        // ==========================================
        // AUTHENTICATE
        // ==========================================

        const loginResult =
            await getCopyleaksToken();


        if (
            !loginResult ||
            !loginResult.access_token
        ) {

            throw new Error(
                "Copyleaks access token is unavailable."
            );

        }


        // ==========================================
        // BASE URL
        // ==========================================

        const baseUrl =
            String(
                process.env.COPYLEAKS_WEBHOOK_BASE ||
                ""
            )
                .trim()
                .replace(
                    /\/+$/,
                    ""
                );


        if (
            !baseUrl
        ) {

            throw new Error(
                "COPYLEAKS_WEBHOOK_BASE is missing."
            );

        }


        // ==========================================
        // EXPORT SECRET
        // ==========================================

        if (
            !process.env.COPYLEAKS_EXPORT_SECRET
        ) {

            throw new Error(
                "COPYLEAKS_EXPORT_SECRET is missing."
            );

        }


        const exportSecret =
            encodeURIComponent(
                process.env
                    .COPYLEAKS_EXPORT_SECRET
            );


        // ==========================================
        // RESULT CALLBACKS
        //
        // Includes plagiarism result IDs.
        // AI result ID should ALSO be included
        // in resultIds by app.js.
        // ==========================================

        const results =
            Array.from(
                new Set(
                    (
                        Array.isArray(resultIds)
                            ? resultIds
                            : []
                    )
                        .filter(
                            resultId =>
                                resultId !== null &&
                                resultId !== undefined
                        )
                        .map(
                            resultId =>
                                String(resultId)
                        )
                )
            )
                .map(
                    resultId => {

                        return {

                            id:
                                resultId,

                            endpoint:
                                `${baseUrl}` +
                                `/api/copyleaks/export/` +
                                `${encodeURIComponent(scanId)}/` +
                                `${encodeURIComponent(exportId)}/` +
                                `result/` +
                                `${encodeURIComponent(resultId)}` +
                                `?token=${exportSecret}`,

                            verb:
                                "POST"

                        };

                    }
                );


        // ==========================================
        // CRAWLED VERSION CALLBACK
        // ==========================================

        const crawledVersion = {

            endpoint:
                `${baseUrl}` +
                `/api/copyleaks/export/` +
                `${encodeURIComponent(scanId)}/` +
                `${encodeURIComponent(exportId)}/` +
                `crawled` +
                `?token=${exportSecret}`,

            verb:
                "POST"

        };


        // ==========================================
        // PDF REPORT CALLBACK
        // ==========================================

        const pdf = {

            endpoint:
                `${baseUrl}` +
                `/api/copyleaks/export/` +
                `${encodeURIComponent(scanId)}/` +
                `${encodeURIComponent(exportId)}/` +
                `pdf` +
                `?token=${exportSecret}`,

            verb:
                "POST"

        };


        // ==========================================
        // EXPORT COMPLETION CALLBACK
        // ==========================================

        const completionWebhook =
            `${baseUrl}` +
            `/api/copyleaks/export/` +
            `${encodeURIComponent(scanId)}/` +
            `${encodeURIComponent(exportId)}/` +
            `completed` +
            `?token=${exportSecret}`;


        // ==========================================
        // EXPORT REQUEST
        //
        // Using the API directly here makes the PDF
        // property explicit and avoids SDK-version
        // differences in CopyleaksExportModel.
        // ==========================================

const exportRequest = {

    completionWebhook:
        completionWebhook,

    maxRetries:
        3,

    results:
        results,

    crawledVersion:
        crawledVersion,

    pdfReport:
        pdf

};


        console.log(
            "COPYLEAKS EXPORT REQUEST:",
            {
                scanId,
                exportId,
                resultCount:
                    results.length,

                pdf:
                    true
            }
        );


        // ==========================================
        // START EXPORT
        // ==========================================

        const response =
            await fetch(
                `https://api.copyleaks.com/v3/downloads/` +
                `${encodeURIComponent(scanId)}/` +
                `export/` +
                `${encodeURIComponent(exportId)}`,
                {

                    method:
                        "POST",

                    headers: {

                        Authorization:
                            `Bearer ${loginResult.access_token}`,

                        "Content-Type":
                            "application/json",

                        Accept:
                            "application/json"

                    },

                    body:
                        JSON.stringify(
                            exportRequest
                        )

                }
            );


        const responseText =
            await response.text();


        let responseData =
            {};


        if (
            responseText
        ) {

            try {

                responseData =
                    JSON.parse(
                        responseText
                    );

            }
            catch {

                responseData = {

                    raw:
                        responseText

                };

            }

        }


        if (
            !response.ok
        ) {

            console.error(
                "COPYLEAKS EXPORT API ERROR:",
                response.status,
                responseData
            );


            throw new Error(
                responseData?.error?.message ||
                responseData?.message ||
                `Copyleaks export failed with HTTP ${response.status}.`
            );

        }


        console.log(
            "COPYLEAKS EXPORT STARTED"
        );


        console.log(
            "SCAN ID:",
            scanId
        );


        console.log(
            "EXPORT ID:",
            exportId
        );


        console.log(
            "PDF REPORT REQUESTED:",
            true
        );


        return {

            success:
                true,

            exportId:
                exportId

        };


    }
    catch (error) {

        console.error(
            "COPYLEAKS EXPORT ERROR:",
            error?.response?.data ||
            error?.message ||
            error
        );


        throw error;

    }

}

async function exportCopyleaksPdfOnly({
    scanId,
    exportId
}) {

    try {

        console.log(
            "COPYLEAKS: Preparing PDF-only export..."
        );


        const loginResult =
            await getCopyleaksToken();


        if (
            !loginResult ||
            !loginResult.access_token
        ) {

            throw new Error(
                "Copyleaks access token is unavailable."
            );

        }


        const baseUrl =
            String(
                process.env.COPYLEAKS_WEBHOOK_BASE ||
                ""
            )
                .trim()
                .replace(/\/+$/, "");


        if (!baseUrl) {

            throw new Error(
                "COPYLEAKS_WEBHOOK_BASE is missing."
            );

        }


        if (
            !process.env.COPYLEAKS_EXPORT_SECRET
        ) {

            throw new Error(
                "COPYLEAKS_EXPORT_SECRET is missing."
            );

        }


        const exportSecret =
            encodeURIComponent(
                process.env.COPYLEAKS_EXPORT_SECRET
            );


        const pdf = {

            endpoint:
                `${baseUrl}` +
                `/api/copyleaks/export/` +
                `${encodeURIComponent(scanId)}/` +
                `${encodeURIComponent(exportId)}/pdf` +
                `?token=${exportSecret}`,

            verb:
                "POST"

        };
const crawledVersion = {

    endpoint:
        `${baseUrl}` +
        `/api/copyleaks/export/` +
        `${encodeURIComponent(scanId)}/` +
        `${encodeURIComponent(exportId)}/crawled` +
        `?token=${exportSecret}`,

    verb:
        "POST"

};

        const completionWebhook =
            `${baseUrl}` +
            `/api/copyleaks/export/` +
            `${encodeURIComponent(scanId)}/` +
            `${encodeURIComponent(exportId)}/completed` +
            `?token=${exportSecret}`;


const exportRequest = {

    completionWebhook:
        completionWebhook,

    maxRetries:
        3,

    pdfReport:
        pdf

};


        console.log(
            "COPYLEAKS PDF REPORT EXPORT REQUEST:",
            {
                scanId,
                exportId
            }
        );


        const response =
            await fetch(
                `https://api.copyleaks.com/v3/downloads/` +
                `${encodeURIComponent(scanId)}/` +
                `export/` +
                `${encodeURIComponent(exportId)}`,
                {
                    method:
                        "POST",

                    headers: {

                        Authorization:
                            `Bearer ${loginResult.access_token}`,

                        "Content-Type":
                            "application/json",

                        Accept:
                            "application/json"

                    },

                    body:
                        JSON.stringify(
                            exportRequest
                        )
                }
            );


        const responseText =
            await response.text();


        let responseData =
            {};


        if (responseText) {

            try {

                responseData =
                    JSON.parse(
                        responseText
                    );

            }
            catch {

                responseData = {
                    raw:
                        responseText
                };

            }

        }


        if (!response.ok) {

            console.error(
                "COPYLEAKS PDF-ONLY EXPORT API ERROR:",
                response.status,
                responseData
            );


            throw new Error(
                responseData?.error?.message ||
                responseData?.message ||
                `Copyleaks PDF export failed with HTTP ${response.status}.`
            );

        }


        console.log(
          "COPYLEAKS PDF REPORT EXPORT STARTED"
        );

        console.log(
            "SCAN ID:",
            scanId
        );

        console.log(
            "EXPORT ID:",
            exportId
        );


        return {
            success:
                true,

            exportId:
                exportId
        };

    }
    catch (error) {

        console.error(
            "COPYLEAKS PDF-ONLY EXPORT ERROR:",
            error?.message ||
            error
        );


        throw error;

    }

}
// ==========================================
// GET COPYLEAKS CREDIT BALANCE
// ==========================================

async function getCopyleaksCreditBalance() {

    const loginResult =
        await getCopyleaksToken();


    if (
        !loginResult ||
        !loginResult.access_token
    ) {

        throw new Error(
            "Copyleaks access token is unavailable."
        );

    }


    const response =
        await fetch(
            "https://api.copyleaks.com/v3/scans/credits",
            {
                method:
                    "GET",

                headers: {

                    Authorization:
                        `Bearer ${loginResult.access_token}`,

                    Accept:
                        "application/json"

                }

            }
        );


    const responseText =
        await response.text();


    let data = {};

    try {

        data =
            responseText
                ? JSON.parse(responseText)
                : {};

    }
    catch {

        data = {
            raw:
                responseText
        };

    }


    if (!response.ok) {

        console.error(
            "COPYLEAKS CREDIT BALANCE ERROR:",
            data
        );


        throw new Error(
            data?.error?.message ||
            data?.message ||
            "Unable to retrieve Copyleaks credit balance."
        );

    }


    return Number(
        data.Amount || 0
    );

}



// ==========================================
// START A PRICE-CHECKED COPYLEAKS SCAN
// ==========================================

async function startCopyleaksPriceCheckedScan(scanId) {
    if (!scanId) {
        throw new Error(
            "Copyleaks scan ID is required."
        );
    }

    const loginResult =
        await getCopyleaksToken();

    if (
        !loginResult ||
        !loginResult.access_token
    ) {
        throw new Error(
            "Copyleaks access token is unavailable."
        );
    }

    let response;

    // =========================================================
    // SEND START REQUEST
    // =========================================================

    try {
        response = await fetch(
            "https://api.copyleaks.com/v3/scans/start",
            {
                method: "PATCH",

                headers: {
                    Authorization:
                        `Bearer ${loginResult.access_token}`,

                    "Content-Type":
                        "application/json",

                    Accept:
                        "application/json"
                },

                body: JSON.stringify({
                    trigger: [
                        scanId
                    ],

                    errorHandling: 0
                })
            }
        );
    }
    catch (networkError) {
        /*
         * IMPORTANT:
         *
         * A network error does NOT necessarily mean
         * Copyleaks rejected the request.
         *
         * The request may already have reached Copyleaks
         * before the connection failed.
         */

        const error =
            new Error(
                "The Copyleaks start request could not be confirmed."
            );

        error.code =
            "COPYLEAKS_START_UNCERTAIN";

        error.definiteFailure =
            false;

        error.originalError =
            networkError;

        throw error;
    }

    // =========================================================
    // READ RESPONSE SAFELY
    // =========================================================

    const responseText =
        await response.text();

    let data = {};

    try {
        data =
            responseText
                ? JSON.parse(
                    responseText
                )
                : {};
    }
    catch {
        data = {
            raw:
                responseText
        };
    }

    // =========================================================
    // HTTP ERROR
    // =========================================================

    if (!response.ok) {
        console.error(
            "COPYLEAKS START SCAN HTTP ERROR:",
            response.status,
            data
        );

        const error =
            new Error(
                data?.error?.message ||
                data?.message ||
                `Copyleaks returned HTTP ${response.status}.`
            );

        error.httpStatus =
            response.status;

        error.responseData =
            data;

        /*
         * 4xx normally means Copyleaks explicitly rejected
         * the request.
         *
         * 5xx is treated as uncertain because the server
         * might have accepted the operation before failing
         * to send the response.
         */
        error.definiteFailure =
            response.status >= 400 &&
            response.status < 500;

        error.code =
            error.definiteFailure
                ? "COPYLEAKS_START_REJECTED"
                : "COPYLEAKS_START_UNCERTAIN";

        throw error;
    }

    // =========================================================
    // SUCCESS / FAILED ARRAYS
    // =========================================================

    const successfulScans =
        Array.isArray(
            data.success
        )
            ? data.success
            : [];

    const failedScans =
        Array.isArray(
            data.failed
        )
            ? data.failed
            : [];

    function getReturnedScanId(item) {
        if (
            typeof item ===
            "string"
        ) {
            return item;
        }

        if (
            item &&
            typeof item ===
            "object"
        ) {
            return String(
                item.id ||
                item.scanId ||
                ""
            );
        }

        return "";
    }

    const scanStarted =
        successfulScans.some(
            (item) =>
                String(
                    getReturnedScanId(
                        item
                    )
                ) ===
                String(scanId)
        );

    if (scanStarted) {
        console.log(
            "COPYLEAKS SCAN START CONFIRMED:",
            scanId
        );

        return {
            ...data,

            confirmed:
                true
        };
    }

    // =========================================================
    // EXPLICITLY FAILED
    // =========================================================

    const failedScan =
        failedScans.find(
            (item) =>
                String(
                    getReturnedScanId(
                        item
                    )
                ) ===
                String(scanId)
        );

    if (failedScan) {
        console.error(
            "COPYLEAKS EXPLICITLY REJECTED SCAN:",
            failedScan
        );

        const error =
            new Error(
                failedScan?.message ||
                failedScan?.error?.message ||
                "Copyleaks rejected the scan."
            );

        error.code =
            "COPYLEAKS_START_REJECTED";

        error.definiteFailure =
            true;

        error.responseData =
            data;

        throw error;
    }

    // =========================================================
    // 200 BUT NO EXPLICIT CONFIRMATION
    // =========================================================

    /*
     * Copyleaks documentation says the scan ID should
     * normally appear in success[].
     *
     * If it doesn't, don't immediately call the scan failed.
     * The final webhook should decide the result.
     */

    console.warn(
        "COPYLEAKS START RESPONSE UNCERTAIN:",
        data
    );

    const error =
        new Error(
            "Copyleaks accepted the request, but the scan start could not be confirmed."
        );

    error.code =
        "COPYLEAKS_START_UNCERTAIN";

    error.definiteFailure =
        false;

    error.responseData =
        data;

    throw error;
}
module.exports = {

    copyleaks,

    getCopyleaksToken,

    submitManuscriptToCopyleaks,

    getCopyleaksCreditBalance,

    startCopyleaksPriceCheckedScan,

    exportCopyleaksDetailedResults,

    exportCopyleaksPdfOnly

};