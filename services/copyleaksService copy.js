const fs = require("fs");

const {
    Copyleaks,
    CopyleaksFileSubmissionModel,
    CopyleaksExportModel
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
        // CREATE COPYLEAKS SUBMISSION
        // ==========================================

        const submission =
            new CopyleaksFileSubmissionModel(
                base64File,
                fileName,
                {

action:
    action,


                    /*
                     * Useful for detailed / hosted
                     * report representation.
                     */
                    includeHtml:
                        true,


                    /*
                     * Keep TRUE while testing.
                     */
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

                        /*
                         * Compare against Internet.
                         */
                        internet:
                            true,


                        /*
                         * Compare against Copyleaks
                         * Shared Data Hub.
                         */
                        copyleaksDb: {

                            /*
                             * Must be true for the
                             * Copyleaks DB flow you
                             * are using.
                             *
                             * Same-group previous
                             * revisions are excluded
                             * using idPattern below.
                             */
                            includeMySubmissions:
                                true,


                            /*
                             * Compare with documents
                             * submitted by others.
                             */
                            includeOthersSubmissions:
                                true

                        },


                        /*
                         * IMPORTANT FOR THESYNC:
                         *
                         * Do not report previous scans
                         * from the SAME research group
                         * as plagiarism matches.
                         *
                         * Example:
                         *
                         * Current:
                         * ts-g27-s5-abc
                         *
                         * Excluded:
                         * ts-g27-*
                         */
                        exclude: {

                            idPattern:
                                sameGroupScanPattern

                        }

                    },


                    // ==================================
                    // INDEXING
                    // ==================================

                    /*
                     * Required when using the
                     * Copyleaks Shared Data Hub
                     * configuration above.
                     */
                    indexing: {

                        copyleaksDb:
                            true

                    },


                    /*
                     * Store/display scan time using
                     * Manila timezone.
                     */
                    scanTimeZone:
                        "Asia/Manila"

                }
            );


        // ==========================================
        // SUBMIT
        // ==========================================

        console.log(
            "COPYLEAKS: Submitting scan..."
        );


        console.log(
            "SCAN ID:",
            scanId
        );


        const response =
            await copyleaks.submitFileAsync(
                loginResult,
                scanId,
                submission
            );


        console.log(
            "COPYLEAKS SCAN SUBMITTED"
        );


        return response;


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


        const loginResult =
            await getCopyleaksToken();


const baseUrl =
    String(
        process.env.COPYLEAKS_WEBHOOK_BASE || ""
    )
        .trim()
        .replace(
    /\/+$/,
    ""
);


        const exportSecret =
            encodeURIComponent(
                process.env.COPYLEAKS_EXPORT_SECRET
            );


        // ==========================================
        // RESULT CALLBACKS
        // ==========================================

        const results =
            resultIds.map(resultId => {

                return {

                    id:
                        String(resultId),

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

            });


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
        // CREATE EXPORT MODEL
        // ==========================================

        const exportModel =
            new CopyleaksExportModel(
                completionWebhook,
                results,
                crawledVersion
            );


        // ==========================================
        // START EXPORT
        // ==========================================

        await copyleaks.exportAsync(
            loginResult,
            scanId,
            exportId,
            exportModel
        );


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


        return {
            success: true,
            exportId
        };


    } catch (error) {

        console.error(
            "COPYLEAKS EXPORT ERROR:",
            error.response?.data ||
            error.message ||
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

async function startCopyleaksPriceCheckedScan(
    scanId
) {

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


    const response =
        await fetch(
            "https://api.copyleaks.com/v3/scans/start",
            {
                method:
                    "PATCH",

                headers: {

                    Authorization:
                        `Bearer ${loginResult.access_token}`,

                    "Content-Type":
                        "application/json",

                    Accept:
                        "application/json"

                },

                body:
                    JSON.stringify({

                        trigger: [
                            scanId
                        ],

                        /*
                         * 0 = cancel request if
                         * one of the scans has an error
                         */
                        errorHandling:
                            0

                    })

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
            "COPYLEAKS START SCAN ERROR:",
            data
        );


        throw new Error(
            data?.error?.message ||
            data?.message ||
            "Unable to start the Copyleaks scan."
        );

    }


    const successfulScans =
        Array.isArray(
            data.success
        )
            ? data.success
            : [];


    if (
        !successfulScans.includes(
            scanId
        )
    ) {

        console.error(
            "COPYLEAKS DID NOT START SCAN:",
            data
        );


        throw new Error(
            "Copyleaks did not start the selected scan."
        );

    }


    return data;

}
module.exports = {

    copyleaks,

    getCopyleaksToken,

    submitManuscriptToCopyleaks,

    getCopyleaksCreditBalance,

    startCopyleaksPriceCheckedScan,

    exportCopyleaksDetailedResults

};