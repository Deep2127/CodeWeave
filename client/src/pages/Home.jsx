import { Link } from "react-router-dom";

function Home()
{
    return (
        <div className="home-page">
            <header className="navbar">
                <div className="logo">CodeWeave</div>

                <div className="nav-actions">
                    <Link to="/login">
                        <button>Login</button>
                    </Link>

                    <Link to="/register">
                        <button>Register</button>
                    </Link>
                </div>
            </header>

            <main className="main-content">
                <section className="hero">
                    <h1>Code together.</h1>

                    <p>
                        A real-time collaborative coding environment
                        for developers and teams.
                    </p>

                    <div className="hero-actions">
                        <Link to="/login">
                            <button className="primary-button">
                                Create Room
                            </button>
                        </Link>

                        <Link to="/login">
                            <button className="secondary-button">
                                Join Room
                            </button>
                        </Link>
                    </div>
                </section>
            </main>
        </div>
    );
}

export default Home;