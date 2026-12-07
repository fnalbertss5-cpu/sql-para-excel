SELECT
    id,
    produto,
    quantidade,
    valor,
    quantidade * valor AS total
FROM vendas;
