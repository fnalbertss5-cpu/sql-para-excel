SELECT
    produto,
    quantidade * valor AS total
FROM vendas
WHERE quantidade * valor >= 700;
