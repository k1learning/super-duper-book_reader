Test library for e2e/onboarding.e2e.cjs. It mirrors a real "add a folder" import.

- research-paper.pdf: a 14-page paper, about 1 MB (tracemonkey.pdf from the Mozilla PDF.js test suite)
- images-and-transparency.pdf: one page of images and transparency, with metadata (alphatrans.pdf, PDF.js test suite)
- encrypted-no-password.pdf: encrypted, but it opens without a password
- needs-password.pdf: asks for a password
- cut-off-download.pdf: the first third of research-paper.pdf, like an interrupted download
- not-really-a-pdf.pdf: a text file with a .pdf name, which must be rejected with a clear message
- reading-list.txt: not a PDF at all, which must be skipped quietly

The derived files were made from research-paper.pdf with pypdf.
