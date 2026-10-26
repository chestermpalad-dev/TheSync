(function (
    root,
    factory
) {

    const api =
        factory();


    if (
        typeof module ===
        "object" &&
        module.exports
    ) {

        module.exports =
            api;

    }


    if (
        root
    ) {

        root.CertificateTemplate =
            api;

    }

})(
    typeof window !==
        "undefined"
        ? window
        : globalThis,

    function () {

        function escapeHtml(
            value
        ) {

            return String(
                value ?? ""
            )
                .replace(
                    /&/g,
                    "&amp;"
                )
                .replace(
                    /</g,
                    "&lt;"
                )
                .replace(
                    />/g,
                    "&gt;"
                )
                .replace(
                    /"/g,
                    "&quot;"
                )
                .replace(
                    /'/g,
                    "&#039;"
                );

        }


        function formatResearchers(
            researchers
        ) {

            const names =
                (
                    Array.isArray(
                        researchers
                    )
                        ? researchers
                        : []
                )
                    .map(
                        name =>
                            String(
                                name ||
                                ""
                            ).trim()
                    )
                    .filter(
                        Boolean
                    );


            if (
                names.length ===
                0
            ) {

                return "";

            }


            if (
                names.length ===
                1
            ) {

                return names[0];

            }


            if (
                names.length ===
                2
            ) {

                return (
                    `${names[0]} and ${names[1]}`
                );

            }


            return (
                `${names
                    .slice(
                        0,
                        -1
                    )
                    .join(
                        ", "
                    )}, and ${
                    names[
                        names.length -
                        1
                    ]
                }`
            );

        }


        const css =
`
@page {
    size: 8.5in 11in;
    margin: 0;
}

* {
    box-sizing: border-box;
}

html,
body {
    margin: 0;
    padding: 0;

    background: #ffffff;
}

.certificate-preview-paper {
    width: 8.5in;
    height: 11in;

    margin: 0;

    box-sizing: border-box;

    padding:
        1.3in
        1in
        1in
        1.3in;

    background: #ffffff;

    color: #000000;

    font-family:
        Arial,
        Helvetica,
        sans-serif;

    font-size: 11pt;

    line-height: 2;

    text-align: center;
}


.certificate-preview-paper h2 {
    margin:
        0 0
        22pt;

    font-family:
        Arial,
        Helvetica,
        sans-serif;

    font-size: 11pt;
    font-weight: 700;

    line-height: 2;

    text-align: center;
}

.certificate-preview-intro {
    margin:
        0 0
        11pt;

    font-size: 11pt;

    line-height: 2;

    text-align: center;
}

.certificate-preview-main {
    display: block;

    width: 100%;

    margin: 0 auto;

    font-size: 11pt;
    font-weight: 700;

    line-height: 2;

    text-transform: uppercase;

    text-align: center;
}

.certificate-preview-underlined {
    text-decoration: underline;

    text-underline-offset: 2px;
}

.certificate-preview-prefix {
    margin:
        11pt 0
        0;

    width: 100%;

    font-size: 11pt;

    line-height: 2;

    text-align: center;
}

.certificate-preview-inline {
    font-size: 11pt;
    font-weight: 700;

    line-height: 2;

    text-transform: uppercase;
}

.certificate-preview-caption {
    display: block;

    margin:
        0 0
        11pt;

    font-size: 11pt;
    font-weight: 400;

    line-height: 2;

    text-align: center;
}

.certificate-preview-statement {
    width: 100%;

    margin:
        11pt 0
        0;

    font-size: 11pt;
    font-weight: 400;

    line-height: 2;

    text-align: justify;

    text-indent: 0;
}

.certificate-preview-signature {
    width: 300px;

    margin:
        40pt auto
        0;

    font-size: 11pt;

    line-height: 2;

    text-align: center;
}


/*
 * Blank area where the Chairperson/person
 * can place their handwritten signature
 * after the certificate is printed.
 */
.certificate-signature-space {
    height: 45pt;
}


.certificate-signature-line {
    width: 100%;

    margin:
        0 auto
        4pt;

    border-bottom:
        1px solid #000000;
}


.certificate-preview-signature strong {
    display: block;

    margin: 0;

    font-size: 11pt;
    font-weight: 700;

    line-height: 2;

    text-transform: uppercase;
}


.certificate-preview-signature span {
    display: block;

    margin-top: 0;

    font-size: 11pt;

    line-height: 2;

    text-align: center;
}
`;


        function buildCertificateMarkup(
            data
        ) {

            const title =
                escapeHtml(
                    data.manuscriptTitle ||
                    ""
                );


            const researchers =
                escapeHtml(
                    formatResearchers(
                        data.researchers
                    )
                );


            const department =
                escapeHtml(
                    data.department ||
                    ""
                );


            const program =
                escapeHtml(
                    data.program ||
                    ""
                );


            const similarity =
                Number.isFinite(
                    Number(
                        data.similarityScore
                    )
                )
                    ? `${Number(
                        data.similarityScore
                    ).toFixed(
                        2
                    )}%`
                    : "0.00%";


            const signatory =
                escapeHtml(
                    data.scannedByName ||
                    ""
                );


            const signatoryTitle =
                escapeHtml(
                    data.scannedByTitle ||
                    ""
                );


            return `
<div class="certificate-preview-paper">



    <h2>
        CERTIFICATE OF MANUSCRIPT ORIGINALITY
    </h2>


    <p class="certificate-preview-intro">
        This is to certify that the research paper entitled,
    </p>


    <strong
        class="
            certificate-preview-main
            certificate-preview-underlined
        "
    >
        ${title}
    </strong>


    <span class="certificate-preview-caption">
        Title of the Manuscript
    </span>


    <p class="certificate-preview-prefix">
        submitted by
        <strong class="certificate-preview-inline">
            ${researchers}
        </strong>
    </p>


    <span class="certificate-preview-caption">
        Name of Researchers
    </span>


    <p class="certificate-preview-prefix">
        of the
        <strong
            class="
                certificate-preview-inline
                certificate-preview-underlined
            "
        >
            ${department}
        </strong>
    </p>


    <span class="certificate-preview-caption">
        Department
    </span>


    <p class="certificate-preview-prefix">
        program under the
        <strong
            class="
                certificate-preview-inline
                certificate-preview-underlined
            "
        >
            ${program}
        </strong>
    </p>


    <span class="certificate-preview-caption">
        Course/Program
    </span>


    <p class="certificate-preview-statement">

        is an outcome of an independent and original work.
        The manuscript received a similarity/plagiarism score of

        <strong>
            ${similarity}
        </strong>,

        which is an acceptable originality score based on our
        institution's policies. Furthermore, the work has also
        not been submitted elsewhere for publication.

    </p>


<div class="certificate-preview-signature">

    <div class="certificate-signature-space"></div>

    <div class="certificate-signature-line"></div>

    <strong>
        ${signatory}
    </strong>

    <span>
        ${signatoryTitle}
    </span>

</div>

</div>
`;

        }


        return {

            css:
                css,

            buildCertificateMarkup:
                buildCertificateMarkup

        };

    }
);