// L'identité de l'exploitant est définie hors Discord, dans les variables Railway.
function isOperator(userId) {
    const ids = String(process.env.PRIME_OPERATOR_IDS || '').split(/[\s,;]+/).filter(id => /^\d{17,20}$/.test(id));
    return ids.includes(String(userId));
}
module.exports = { isOperator };
