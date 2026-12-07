from pathlib import Path
import sqlite3

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "dados_teste.db"


def popular_banco_teste(caminho_banco: Path | str = DB_PATH) -> None:
    conexao = sqlite3.connect(caminho_banco)
    cursor = conexao.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS vendas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        produto TEXT,
        quantidade INTEGER,
        valor REAL
    )
    """)

    cursor.execute("DELETE FROM vendas")
    try:
        cursor.execute("DELETE FROM sqlite_sequence WHERE name = 'vendas'")
    except sqlite3.OperationalError:
        pass

    cursor.executemany(
        "INSERT INTO vendas (produto, quantidade, valor) VALUES (?, ?, ?)",
        [
            ("Teclado", 3, 250.0),
            ("Mouse", 5, 120.0),
            ("Monitor", 2, 980.0),
        ],
    )

    conexao.commit()
    conexao.close()
    print("Banco dados_teste.db pronto!")


if __name__ == "__main__":
    popular_banco_teste()
